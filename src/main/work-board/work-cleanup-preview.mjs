import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { inspectIosBuildCaches, diskBytes } from './ios-build-cache.mjs'
import { scanBuildArtifacts } from './work-build-artifacts.mjs'
import { assertUnshared, listShells } from './workspace-shells.mjs'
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

export async function buildPreview(
  { workspaces, workItems, projects: projectStore, context, inspect, previews, busy },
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
  const deadline = Date.now() + 90000
  const cacheMode = mode === 'cache'
  const targetId = workItemId ? workItems.getItem(workItemId).item.id : undefined
  const shells = workItemId ? [] : listShells(workspaces)
  let projects = []
  let orcaWarning
  if (includeOrcaProjects) {
    try {
      projects = (await projectStore.list()).filter(isLocalFolder)
    } catch (error) {
      orcaWarning = `未能读取 Orca 项目，本次只清理本地 Workspace：${message(error)}`
    }
  }
  const entries = []
  for (const item of (targetId
    ? [workItems.getItem(targetId).item]
    : workItems.getSnapshot().items
  ).filter(
    (entry) =>
      (entry.status === 'done' || mode === 'overview' || (cacheMode && targetId)) &&
      (!targetId || entry.id === targetId)
  )) {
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
    entries.push(entry)
    if (!item.workspaceId) {
      continue
    }
    try {
      if (Date.now() > deadline) {
        throw new Error('预览超时，请按 Work 单独检查')
      }
      const { workspace } = context(item.id, null, { requireDone: mode === 'full' })
      entry.workspaceName = workspace.name
      entry.workspacePath = workspace.workspacePath
      entry.identity = identity(workspace)
      const exists = await workspaces.git.inspectWorkspaceDirectory({
        ...workspace,
        workspaceRoot: workspaces.store.getSettings().workspace_root
      })
      if (item.status === 'done') {
        assertUnshared(workspaces.store, workspace)
      }
      if (cacheMode) {
        entry.repositoryStates = workspace.repositories.map((r) => r.status)
      }
      if (includeIosCaches || cacheMode || mode === 'overview') {
        for (const repository of workspace.repositories) {
          entry.iosCaches.push(
            ...(await inspectIosBuildCaches(repository, workspace.workspacePath))
          )
        }
      }
      for (const cache of entry.iosCaches) {
        if (cache.reason) {
          entry.skippedArtifacts.push({ path: cache.path, reason: cache.reason })
        }
      }
      const bytes = (targets) => targets.reduce((sum, c) => sum + (c.bytes ?? 0), 0)
      if (exists) {
        try {
          entry.totalBytes = (await diskBytes(workspace.workspacePath)) + bytes(entry.iosCaches)
        } catch (error) {
          entry.skippedArtifacts.push({ path: workspace.workspacePath, reason: message(error) })
        }
        if (mode !== 'usage') {
          await scanBuildArtifacts(workspaces, workspace, entry, deadline)
        }
      } else {
        entry.totalBytes = bytes(entry.iosCaches)
      }
      entry.cacheBytes = bytes(entry.artifacts) + bytes(entry.iosCaches.filter((c) => !c.reason))
      if (mode === 'usage') {
        entry.retained = exists && workspace.repositories.some((r) => r.status !== 'cleaned')
        continue
      }
      if (cacheMode || item.status !== 'done') {
        context(item.id, entry, { requireDone: false })
        entry.status = entry.cacheBytes ? 'ready' : 'skipped'
        entry.reason = entry.cacheBytes
          ? '仅清理可重建的构建产物，保留代码和工作树'
          : '没有可安全清理的构建产物'
        continue
      }
      if (shells.some((shell) => shell.id === workspace.id) && !entry.iosCaches.length) {
        entry.reason = '已清理的空壳目录'
        continue
      }
      if (rootContents && exists) {
        entry.rootPlan = await workspaces.git.inspectRootContents(
          workspace,
          workspaces.store.getSettings().workspace_root
        )
        entry.rootEntries = entry.rootPlan.entries.map((target) => target.name)
      }
      if (includeResiduals) {
        entry.residuals = []
        for (const repository of workspace.repositories.filter(
          (repo) => repo.status !== 'cleaned'
        )) {
          const residual = await workspaces.git.inspectResidual(repository, workspace.workspacePath)
          if (residual) {
            entry.residuals.push({ ...residual, repositoryId: repository.repositoryId })
          }
        }
        if (entry.residuals.length && !rootContents) {
          context(item.id, entry)
          entry.status = 'residual'
          entry.reason = 'Git 登记失效，无法核实未提交修改，默认保留残留目录'
          continue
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
      const cacheOnly = workspace.repositories.every(
        (repository) => repository.status === 'cleaned'
      )
      if (
        cacheOnly &&
        !entry.iosCaches.length &&
        !entry.orcaProject &&
        !entry.rootEntries?.length
      ) {
        entry.reason = rootContents ? '根目录仅保留 AGENTS.md' : 'worktree 已清理'
        continue
      }
      const inspections = await inspect(workspace, true, entry.residuals)
      context(item.id, entry)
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
            await assertPushed(repository, false)
          } catch {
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
    } catch (error) {
      entry.reason = message(error)
    }
  }
  if (mode === 'overview' || mode === 'usage') {
    return {
      entries: entries.map(
        ({ identity: _identity, version: _version, rootPlan: _plan, ...entry }) => entry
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
      ({ identity: _identity, version: _version, rootPlan: _plan, ...entry }) => entry
    )
  }
}
