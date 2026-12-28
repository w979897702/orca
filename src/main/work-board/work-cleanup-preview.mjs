import {
  mapWithConcurrencyUntilFailure,
  settleAllOrThrowFirst
} from '../../shared/concurrency/map-with-concurrency.ts'
import { inspectBoardDirectory } from './workspace-worktree-inspection.mjs'
import { cleanupItems } from './board-item-rows.mjs'
import { lstat, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { iosCacheSnapshot, previewIosBuildCaches, diskBytes } from './ios-build-cache.mjs'
import { scanBuildArtifacts } from './work-build-artifacts.mjs'
import { assertUnshared, listShells, workspaceShell } from './workspace-shells.mjs'
import { assertPushed, expiredWork } from './work-reclaim.mjs'
const PREVIEW_TTL = 10 * 60_000
export const message = (error) =>
  (error instanceof Error ? error.message : '清理失败').slice(0, 1_000)

export function isLocalFolder(repo) {
  return (
    repo.kind === 'folder' &&
    !repo.connectionId &&
    (!repo.executionHostId || repo.executionHostId === 'local')
  )
}

export function identity(workspace) {
  return JSON.stringify({
    id: workspace.id,
    path: workspace.workspacePath,
    branch: workspace.branchName,
    repositories: workspace.repositories.map((entry) => [
      entry.repositoryId,
      entry.sourcePath,
      entry.worktreePath
    ])
  })
}

// 只用于体积统计。含手写说明的 AGENTS.md 仍须通过独立的空壳安全检查才能删除。
async function smallRootSize(directory) {
  const names = await readdir(directory)
  if (!names.length) {
    return 0
  }
  if (names.length === 1 && names[0] === 'AGENTS.md') {
    const file = await lstat(path.join(directory, names[0]))
    if (file.isFile()) {
      return file.blocks * 512
    }
  }
  return null
}

const bytes = (targets) => targets.reduce((sum, c) => sum + (c.bytes ?? 0), 0)

async function measureWorkspace(
  entry,
  workspace,
  {
    workspaces,
    mode,
    cacheMode,
    snapshot,
    signal,
    sizeDeadline,
    deadline,
    includeIosCaches,
    target
  },
  { exists, cacheOnly, small }
) {
  if (cacheMode) {
    entry.repositoryStates = workspace.repositories.map((r) => r.status)
    if (!cacheOnly) {
      const checked = await inspectBoardDirectory(workspace)
      entry.problems = checked.repositories.map((repo) => repo.worktreeProblem)
    }
  }
  if (includeIosCaches || cacheMode || mode === 'overview') {
    for (const repository of workspace.repositories) {
      signal.throwIfAborted()
      entry.iosCaches.push(
        ...(await previewIosBuildCaches(repository, workspace.workspacePath, snapshot))
      )
    }
  }
  for (const cache of entry.iosCaches) {
    if (cache.reason) {
      entry.skippedArtifacts.push({ path: cache.path, reason: cache.reason })
    }
  }
  const checked = new Map()
  const estimate = async () => {
    // 缓存占用未知时总量必然未知，无需再遍历整棵工作树。
    if (entry.iosCaches.some((cache) => cache.bytes === null)) {
      return
    }
    if (small !== null) {
      entry.totalBytes = small + bytes(entry.iosCaches)
      return
    }
    try {
      if (!target && Date.now() > sizeDeadline) {
        throw new Error('占用统计超时')
      }
      entry.totalBytes = (await diskBytes(workspace.workspacePath, signal)) + bytes(entry.iosCaches)
    } catch (error) {
      signal.throwIfAborted()
      entry.skippedArtifacts.push({
        path: workspace.workspacePath,
        reason: error.timedOut ? '占用统计超时' : message(error)
      })
    }
  }
  await settleAllOrThrowFirst([
    estimate(),
    ...(exists && !cacheOnly && (cacheMode || mode === 'overview')
      ? [scanBuildArtifacts(workspaces, workspace, entry, deadline, signal, checked)]
      : [])
  ])
  entry.cacheBytes = bytes(entry.artifacts) + bytes(entry.iosCaches.filter((c) => !c.reason))
  return checked
}

async function inspectFullCleanup(
  entry,
  workspace,
  { workspaces, context, signal, projects, rootContents, includeResiduals },
  { exists, cacheOnly, checked }
) {
  if (rootContents && exists) {
    entry.rootPlan = await workspaces.git.inspectRootContents(
      workspace,
      workspaces.store.getSettings().workspace_root,
      signal
    )
    entry.rootEntries = entry.rootPlan.entries.map((target) => target.name)
  }
  if (includeResiduals) {
    entry.residuals = []
    for (const repository of workspace.repositories.filter((repo) => repo.status !== 'cleaned')) {
      const residual = await workspaces.git.inspectResidual(
        repository,
        workspace.workspacePath,
        signal
      )
      if (residual) {
        entry.residuals.push({ ...residual, repositoryId: repository.repositoryId })
      }
    }
    if (entry.residuals.length && !rootContents) {
      context(entry.workItemId, entry)
      entry.status = 'residual'
      entry.reason = 'Git 登记失效，无法核实未提交修改，默认保留残留目录'
      return entry
    }
  }
  const project = projects.find((repo) => repo.path === workspace.workspacePath)
  if (project) {
    entry.orcaProject = { id: project.id, displayName: project.displayName }
  }
  const blocked = entry.iosCaches.find((cache) => cache.reason)
  if (blocked) {
    throw new Error(blocked.reason)
  }
  if (cacheOnly && !entry.iosCaches.length && !entry.orcaProject && !entry.rootEntries?.length) {
    entry.reason = rootContents ? '根目录仅保留 AGENTS.md' : 'worktree 已清理'
    return entry
  }
  const inspections = await inspectWorktrees(
    workspaces.git,
    workspace,
    true,
    entry.residuals,
    signal,
    checked
  )
  context(entry.workItemId, entry)
  entry.dirtyRepositories = inspections
    .filter(({ inspection }) => inspection.dirty)
    .map(({ repository }) => repository.name)
  for (const target of entry.rootPlan?.entries ?? []) {
    for (const tree of target.worktrees) {
      if (tree.dirty) {
        entry.dirtyRepositories.push(path.relative(workspace.workspacePath, tree.worktreePath))
      }
    }
  }
  if (entry.overdue) {
    for (const { repository, inspection } of inspections) {
      if (inspection.missing) {
        continue
      }
      try {
        await assertPushed(repository, false, signal)
      } catch {
        signal.throwIfAborted()
        entry.unpublished.push(repository.name)
      }
    }
  }
  entry.status = entry.dirtyRepositories.length ? 'dirty' : 'ready'
  entry.reason =
    entry.status === 'dirty'
      ? '有未提交修改，默认跳过；勾选后将永久删除这些修改'
      : cacheOnly
        ? 'worktree 已清理，可补清列出的目标'
        : '可以安全清理'
  if (entry.residuals?.length) {
    entry.status = 'residual'
    entry.reason = 'Git 登记失效，无法核实未提交修改。确认后将永久删除列出的残留目录和其他目标'
  } else if (entry.rootEntries?.length && entry.status === 'ready') {
    entry.reason = '确认后永久删除列出的根目录项'
  }
}

async function previewEntry(item, options) {
  const { workspaces, signal, target, cacheMode, mode, context, shellsById, projects } = options
  signal.throwIfAborted()
  const entry = {
    workItemId: item.id,
    identifier: item.identifier,
    title: item.title,
    version: item.version,
    completedAt: item.completedAt,
    updatedAt: item.updatedAt,
    createdAt: item.createdAt,
    workspaceId: item.workspaceId,
    workspaceName: null,
    workspacePath: null,
    status: 'skipped',
    reason: '没有关联 Workspace',
    dirtyRepositories: [],
    iosCaches: [],
    artifacts: [],
    skippedArtifacts: [],
    cacheBytes: 0,
    totalBytes: null,
    overdue: expiredWork(item),
    unpublished: []
  }
  if (!item.workspaceId) {
    return entry
  }
  try {
    const { workspace } = context(item.id, null, { requireDone: mode === 'full', item })
    entry.workspaceName = workspace.name
    entry.workspacePath = workspace.workspacePath
    entry.identity = identity(workspace)
    const cacheOnly = workspace.repositories.every((repository) => repository.status === 'cleaned')
    const shell = !cacheOnly
      ? undefined
      : target
        ? await workspaceShell(workspaces, workspace.workspacePath)
        : shellsById.get(workspace.id)
    const exists = await workspaces.git.inspectWorkspaceDirectory({
      ...workspace,
      workspaceRoot: workspaces.store.getSettings().workspace_root
    })
    if (item.status === 'done' || cacheMode) {
      assertUnshared(workspaces.store, workspace, cacheMode ? item.id : null)
    }
    const small = exists ? (shell?.bytes ?? (await smallRootSize(workspace.workspacePath))) : 0
    const checked = await measureWorkspace(entry, workspace, options, { exists, cacheOnly, small })
    if (
      !target &&
      cacheOnly &&
      small !== null &&
      !entry.iosCaches.length &&
      (shell || !projects.some((repo) => repo.path === workspace.workspacePath))
    ) {
      entry.reason = shell ? '已清理的空壳目录' : 'worktree 已清理'
      return entry
    }
    if (mode === 'usage') {
      entry.retained = exists && workspace.repositories.some((r) => r.status !== 'cleaned')
      return entry
    }
    if (cacheMode || item.status !== 'done') {
      context(item.id, entry, { requireDone: false })
      entry.status = entry.cacheBytes ? 'ready' : 'skipped'
      entry.reason = entry.cacheBytes
        ? '仅清理可重建的构建产物，保留代码和工作树'
        : '没有可安全清理的构建产物'
      return entry
    }
    await inspectFullCleanup(entry, workspace, options, { exists, cacheOnly, checked })
  } catch (error) {
    signal.throwIfAborted()
    entry.reason = message(error)
  }
  return entry
}

export async function buildPreview(
  { workspaces, workItems, projects: projectStore, context, previews, busy, signal },
  {
    mode = 'full',
    workItemId,
    includeIosCaches = false,
    includeResiduals = false,
    includeOrcaProjects = false,
    rootContents = false
  } = {}
) {
  if (busy) {
    throw new Error('已有批量清理正在执行，请完成后再预检')
  }
  if (mode !== 'usage') {
    for (const [id, preview] of previews) {
      if (preview.expiresAt <= Date.now()) {
        previews.delete(id)
      }
    }
  }
  signal.throwIfAborted()
  const snapshot = iosCacheSnapshot(signal)
  const sizeDeadline = Date.now() + 6000
  const deadline = Date.now() + 30000
  const cacheMode = mode === 'cache'
  const target = workItemId ? workItems.getItem(workItemId).item : undefined
  const shells = workItemId ? [] : await listShells(workspaces, signal)
  const shellsById = new Map(shells.map((shell) => [shell.id, shell]))
  signal.throwIfAborted()
  let projects = []
  let orcaWarning
  if (includeOrcaProjects) {
    try {
      projects = (await projectStore.list()).filter(isLocalFolder)
    } catch (error) {
      orcaWarning = `未能读取 Orca 项目，本次只清理本地 Workspace：${message(error)}`
    }
  }
  const items = (target ? [target] : cleanupItems(workspaces.store.db)).filter(
    (entry) => entry.status === 'done' || mode === 'overview' || (cacheMode && target)
  )
  const options = {
    workspaces,
    context,
    signal,
    mode,
    includeIosCaches,
    includeResiduals,
    rootContents,
    snapshot,
    sizeDeadline,
    deadline,
    cacheMode,
    target,
    shellsById,
    projects
  }
  const entries = await mapWithConcurrencyUntilFailure(items, 2, (item) =>
    previewEntry(item, options)
  )
  signal.throwIfAborted()
  if (mode === 'overview' || mode === 'usage') {
    return {
      entries: entries.map(
        ({
          identity: _identity,
          version: _version,
          rootPlan: _plan,
          problems: _problems,
          ...entry
        }) => entry
      ),
      shells,
      mode
    }
  }
  const previewId = randomUUID()
  const expiresAt = Date.now() + PREVIEW_TTL
  while (previews.size >= 20) {
    previews.delete(previews.keys().next().value)
  }
  previews.set(previewId, { entries, expiresAt, mode, shells })
  return {
    previewId,
    mode,
    shells,
    expiresAt,
    orcaWarning,
    rootContents,
    entries: entries.map(
      ({
        identity: _identity,
        version: _version,
        rootPlan: _plan,
        problems: _problems,
        ...entry
      }) => entry
    )
  }
}

export async function inspectWorktrees(
  git,
  workspace,
  force = false,
  residuals = [],
  signal,
  checked
) {
  const inspections = []
  for (const repository of workspace.repositories.filter((entry) => entry.status !== 'cleaned')) {
    if (residuals.some((entry) => entry.repositoryId === repository.repositoryId)) {
      continue
    }
    try {
      const inspection = await (checked?.get(repository.repositoryId) ??
        git.inspectCleanup({
          repository,
          signal,
          branchName: workspace.branchName,
          worktreePath: repository.worktreePath,
          workspacePath: workspace.workspacePath,
          allowDirty: force === true || (Array.isArray(force) && force.includes(repository.name)),
          verifyOwnership: true
        }))
      inspections.push({ repository, inspection })
    } catch (error) {
      const recorded = repository.worktreeProblem ? repository.recordedError : repository.error
      const current = message(error)
      if (!recorded) {
        throw error
      }
      const same = recorded === current || recorded.endsWith(`；删除后核验：${current}`)
      throw new Error(same ? recorded : `${recorded}；当前核验：${current}`, { cause: error })
    }
  }
  return inspections
}
