import { assertManagedDirectory } from './direct-workspace.mjs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  inspectIosBuildCache,
  removeIosBuildCache,
  verifyIosBuildCache
} from './ios-build-cache.mjs'

const PREVIEW_TTL = 10 * 60_000
const message = (error) => (error instanceof Error ? error.message : '清理失败').slice(0, 1_000)

function isLocalFolder(repo) {
  return (
    repo.kind === 'folder' &&
    !repo.connectionId &&
    (!repo.executionHostId || repo.executionHostId === 'local')
  )
}

function identity(workspace) {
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

export class WorkItemCleanupService {
  constructor({ workItems, workspaces, projects }) {
    this.projects = projects
    this.workItems = workItems
    this.workspaces = workspaces
    this.previews = new Map()
    this.busy = false
    this.jobs = new Map()
    this.latestJobId = null
    this.db = workspaces.store?.db
    if (this.db) {
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS workspace_cleanup_jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)'
      )
      const unfinished = this.db
        .prepare(
          "SELECT id, payload FROM workspace_cleanup_jobs WHERE json_extract(payload, '$.status') = 'running'"
        )
        .all()
      for (const row of unfinished) {
        const job = JSON.parse(row.payload)
        if (Number.isInteger(job.ownerPid)) {
          try {
            process.kill(job.ownerPid, 0)
            continue
          } catch (error) {
            if (error.code !== 'ESRCH') {
              continue
            }
          }
        }
        job.status = 'failed'
        job.error = `服务重启，清理中断；请核对${job.currentRepository ? ` ${job.currentRepository} 的` : ''}实际状态后重新预检`
        job.finishedAt = new Date().toISOString()
        this.#saveJob(job)
      }
    }
  }

  #saveJob(job) {
    if (this.db) {
      this.db
        .prepare(
          'INSERT INTO workspace_cleanup_jobs (id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
        )
        .run(job.id, JSON.stringify(job), new Date().toISOString())
    }
  }

  #context(id, expected, { requireDone = true } = {}) {
    const { item } = this.workItems.getItem(id)
    if (requireDone && item.status !== 'done') {
      throw new Error('工作项已不再是已完成状态')
    }
    if (item.workspaceBinding !== 'exclusive') {
      throw new Error('仅清理专属 Workspace，旧共享环境请单独处理')
    }
    if (
      expected &&
      (item.version !== expected.version || item.workspaceId !== expected.workspaceId)
    ) {
      throw new Error('工作项已更新，请重新预检')
    }
    const workspace = this.workspaces.getWorkspace(item.workspaceId)
    assertManagedDirectory(workspace)
    if (
      this.workspaces.jobs.has(workspace.id) ||
      workspace.repositories.some((entry) => ['pending', 'creating'].includes(entry.status))
    ) {
      throw new Error('Workspace 正在准备，请稍后重试')
    }
    if (expected && identity(workspace) !== expected.identity) {
      throw new Error('Workspace 仓库或路径已变化，请重新预检')
    }
    return { item, workspace }
  }

  async #inspect(workspace, force = false, residuals = []) {
    const inspections = []
    for (const repository of workspace.repositories.filter((entry) => entry.status !== 'cleaned')) {
      if (residuals.some((entry) => entry.repositoryId === repository.repositoryId)) {
        continue
      }
      try {
        const inspection = await this.workspaces.git.inspectCleanup({
          repository,
          branchName: workspace.branchName,
          worktreePath: repository.worktreePath,
          workspacePath: workspace.workspacePath,
          allowDirty: force,
          verifyOwnership: true
        })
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

  async cleanupForDeletion(id, ifVersion, removeItem) {
    if (this.busy) {
      throw new Error('已有 Workspace 清理正在执行，请稍后重试')
    }
    if (!Number.isInteger(ifVersion) || ifVersion < 1) {
      throw new Error('工作项版本无效，请重新读取后重试')
    }
    this.busy = true
    let started = false
    try {
      const { item, workspace } = this.#context(id, null, { requireDone: false })
      if (item.version !== ifVersion) {
        throw new Error('工作项已更新，请重新读取后重试')
      }
      const expected = {
        version: ifVersion,
        workspaceId: item.workspaceId,
        identity: identity(workspace)
      }
      const context = () => this.#context(id, expected, { requireDone: false })
      const inspections = await this.#inspect(workspace)
      context()
      await this.workspaces.archiveWorkspace(workspace.id)
      started = true
      for (const { repository } of inspections) {
        context()
        const inspection = await this.workspaces.git.inspectCleanup({
          repository,
          branchName: workspace.branchName,
          worktreePath: repository.worktreePath,
          workspacePath: workspace.workspacePath,
          verifyOwnership: true
        })
        context()
        await this.workspaces.removeWorkspaceWorktree(workspace.id, repository, inspection)
      }
      context()
      return removeItem()
    } catch (error) {
      throw new Error(`${started ? 'Workspace 已归档，部分仓库可能已清理；' : ''}${message(error)}`)
    } finally {
      this.busy = false
    }
  }

  async preview({
    workItemId,
    includeIosCaches = false,
    includeResiduals = false,
    includeOrcaProjects = false,
    rootContents = false
  } = {}) {
    if (this.busy) {
      throw new Error('已有批量清理正在执行，请完成后再预检')
    }
    for (const [id, preview] of this.previews) {
      if (preview.expiresAt <= Date.now()) {
        this.previews.delete(id)
      }
    }
    let projects = []
    let orcaWarning
    if (includeOrcaProjects) {
      try {
        projects = (await this.projects.list()).filter(isLocalFolder)
      } catch (error) {
        orcaWarning = `未能读取 Orca 项目，本次只清理本地 Workspace：${message(error)}`
      }
    }
    const entries = []
    for (const item of this.workItems
      .getSnapshot()
      .items.filter(
        (entry) => entry.status === 'done' && (!workItemId || entry.id === workItemId)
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
        dirtyRepositories: []
      }
      entries.push(entry)
      if (!item.workspaceId) {
        continue
      }
      try {
        const { workspace } = this.#context(item.id)
        entry.workspaceName = workspace.name
        entry.workspacePath = workspace.workspacePath
        entry.identity = identity(workspace)
        if (rootContents) {
          entry.rootPlan = await this.workspaces.git.inspectRootContents(
            workspace,
            this.workspaces.store.getSettings().workspace_root
          )
          entry.rootEntries = entry.rootPlan.entries.map((target) => target.name)
        }
        if (includeResiduals) {
          entry.residuals = []
          for (const repository of workspace.repositories.filter(
            (repo) => repo.worktreeProblem && repo.status !== 'cleaned'
          )) {
            const residual = await this.workspaces.git.inspectResidual(
              repository,
              workspace.workspacePath
            )
            if (residual) {
              entry.residuals.push({ ...residual, repositoryId: repository.repositoryId })
            }
          }
          if (entry.residuals.length && !rootContents) {
            this.#context(item.id, entry)
            entry.status = 'residual'
            entry.reason = 'Git 标记和登记已缺失，默认保留残留目录'
            continue
          }
        }
        const project = projects.find((repo) => repo.path === workspace.workspacePath)
        if (project) {
          entry.orcaProject = { id: project.id, displayName: project.displayName }
        }
        entry.iosCaches = []
        if (includeIosCaches) {
          for (const repository of workspace.repositories) {
            const cache = await inspectIosBuildCache(
              repository.worktreePath,
              workspace.workspacePath
            )
            if (cache) {
              entry.iosCaches.push({ ...cache, worktreePath: repository.worktreePath })
            }
          }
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
        const inspections = await this.#inspect(workspace, true, entry.residuals)
        this.#context(item.id, entry)
        entry.dirtyRepositories = inspections
          .filter(({ inspection }) => inspection.dirty)
          .map(({ repository }) => repository.name)
        for (const target of entry.rootPlan?.entries ?? []) {
          for (const tree of target.worktrees) {
            if (tree.dirty) {
              entry.dirtyRepositories.push(
                path.relative(workspace.workspacePath, tree.worktreePath)
              )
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
          entry.reason = '确认后清理列出的残留目录和其他目标'
        } else if (entry.rootEntries?.length && entry.status === 'ready') {
          entry.reason = '确认后永久删除列出的根目录项'
        }
      } catch (error) {
        entry.reason = message(error)
      }
    }
    const previewId = randomUUID()
    const expiresAt = Date.now() + PREVIEW_TTL
    while (this.previews.size >= 20) {
      this.previews.delete(this.previews.keys().next().value)
    }
    this.previews.set(previewId, { entries, expiresAt })
    return {
      previewId,
      expiresAt,
      orcaWarning,
      rootContents,
      entries: entries.map(
        ({ identity: _identity, version: _version, rootPlan: _plan, ...entry }) => entry
      )
    }
  }

  getJob(id = this.latestJobId) {
    const stored = this.jobs.get(id)
    if (stored) {
      return { job: structuredClone(stored.job) }
    }
    if (!this.db) {
      return { job: null }
    }
    const row = id
      ? this.db.prepare('SELECT payload FROM workspace_cleanup_jobs WHERE id = ?').get(id)
      : this.db
          .prepare('SELECT payload FROM workspace_cleanup_jobs ORDER BY updated_at DESC LIMIT 1')
          .get()
    return { job: row ? JSON.parse(row.payload) : null }
  }

  execute(input) {
    if (
      !Array.isArray(input?.forceWorkspaceIds) ||
      input.forceWorkspaceIds.some((id) => typeof id !== 'string')
    ) {
      throw new Error('强制清理选择无效')
    }
    const selection = JSON.stringify([...new Set(input.forceWorkspaceIds)].sort())
    const existing = this.jobs.get(input.previewId)
    if (existing) {
      if (existing.selection !== selection) {
        throw new Error('此预检已提交，不能更换强制清理选择')
      }
      return this.getJob(input.previewId)
    }
    if (this.busy) {
      throw new Error('已有批量清理正在执行，请勿重复提交')
    }
    const preview = this.previews.get(input?.previewId)
    if (!preview || preview.expiresAt <= Date.now()) {
      throw new Error('预检已过期或已使用，请先核对结果并重新预检')
    }
    const forceIds = new Set(input.forceWorkspaceIds)
    for (const id of forceIds) {
      if (
        !preview.entries.some(
          (entry) => entry.workspaceId === id && ['dirty', 'residual'].includes(entry.status)
        )
      ) {
        throw new Error('强制选择必须来自本次预检中列出的待强制清理 Workspace')
      }
    }
    // 先消费凭据，未知结果或重复请求不能再次执行删除。
    this.previews.delete(input.previewId)
    this.busy = true
    const job = {
      id: input.previewId,
      ownerPid: process.pid,
      status: 'running',
      totalCount: preview.entries.length,
      completedCount: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      result: { results: [], cleanedCount: 0, skippedCount: 0, failedCount: 0 }
    }
    while (this.jobs.size >= 20) {
      this.jobs.delete(this.jobs.keys().next().value)
    }
    this.jobs.set(job.id, { job, selection })
    this.latestJobId = job.id
    this.#saveJob(job)
    // 先返回受理结果，耗时检查与删除不占用提交请求的生命周期。
    setImmediate(() => {
      void this.#run(preview, forceIds, job)
        .then(() => {
          job.status = 'completed'
        })
        .catch((error) => {
          job.status = 'failed'
          job.error = message(error)
        })
        .finally(() => {
          job.finishedAt = new Date().toISOString()
          this.#saveJob(job)
          this.busy = false
        })
    })
    return this.getJob(job.id)
  }

  async #run(preview, forceIds, job) {
    const recordProgress = (result) => {
      job.completedCount += 1
      job.result.results.push(result)
      if (result.status === 'cleaned') {
        job.result.cleanedCount += 1
      } else if (result.status === 'failed') {
        job.result.failedCount += 1
      } else {
        job.result.skippedCount += 1
      }
      job.currentRepository = null
      this.#saveJob(job)
    }
    for (const entry of preview.entries) {
      const result = {
        workItemId: entry.workItemId,
        identifier: entry.identifier,
        workspaceId: entry.workspaceId,
        status: 'skipped',
        message: entry.reason
      }
      const force = forceIds.has(entry.workspaceId)
      const allowDirty = force && entry.dirtyRepositories.length > 0
      if (entry.status === 'skipped' || (['dirty', 'residual'].includes(entry.status) && !force)) {
        recordProgress(result)
        continue
      }
      let started = false
      try {
        const { workspace } = this.#context(entry.workItemId, entry)
        const workspaceRoot = entry.rootPlan && this.workspaces.store.getSettings().workspace_root
        if (
          entry.rootPlan &&
          JSON.stringify(
            await this.workspaces.git.inspectRootContents(workspace, workspaceRoot)
          ) !== JSON.stringify(entry.rootPlan)
        ) {
          throw new Error('Workspace 根目录清单已变化，请重新预检')
        }
        if (entry.status === 'residual') {
          for (const residual of entry.residuals) {
            const repository = this.#context(entry.workItemId, entry).workspace.repositories.find(
              (repo) => repo.repositoryId === residual.repositoryId
            )
            job.currentRepository = residual.worktreePath
            this.#saveJob(job)
            started = true
            await this.workspaces.git.removeResidual(
              repository,
              workspace.workspacePath,
              residual,
              () => this.#context(entry.workItemId, entry)
            )
            this.workspaces.recordCleanedWorktree(workspace.id, repository.repositoryId, {
              preserveAgents: Boolean(entry.rootPlan)
            })
          }
          if (!entry.rootPlan) {
            result.status = 'cleaned'
            result.message = `已强制清理残留：${entry.residuals.map((residual) => residual.worktreePath).join('、')}`
            recordProgress(result)
            continue
          }
        }
        const inspections = await this.#inspect(
          this.#context(entry.workItemId, entry).workspace,
          allowDirty
        )
        for (const cache of entry.iosCaches) {
          await verifyIosBuildCache(cache, workspace)
        }
        this.#context(entry.workItemId, entry)
        // 所有目标检查通过后才归档；未勾选脏环境或过期状态不会产生归档副作用。
        await this.workspaces.archiveWorkspace(workspace.id)
        started = true
        for (const { repository } of inspections) {
          this.#context(entry.workItemId, entry)
          const inspection = await this.workspaces.git.inspectCleanup({
            repository,
            branchName: workspace.branchName,
            worktreePath: repository.worktreePath,
            workspacePath: workspace.workspacePath,
            allowDirty: allowDirty && entry.dirtyRepositories.includes(repository.name),
            verifyOwnership: true
          })
          this.#context(entry.workItemId, entry)
          job.currentRepository = `${entry.identifier} / ${repository.name}`
          this.#saveJob(job)
          await this.workspaces.removeWorkspaceWorktree(workspace.id, repository, inspection, {
            force: allowDirty && entry.dirtyRepositories.includes(repository.name),
            preserveAgents: Boolean(entry.rootPlan)
          })
          job.currentRepository = null
          this.#saveJob(job)
        }
        for (const cache of entry.iosCaches) {
          job.currentRepository = cache.path
          this.#saveJob(job)
          await removeIosBuildCache(cache, workspace, () => this.#context(entry.workItemId, entry))
        }
        if (entry.rootPlan) {
          await this.workspaces.git.removeRootEntries(
            workspace,
            workspaceRoot,
            entry.rootPlan,
            () => this.#context(entry.workItemId, entry)
          )
        }
        if (entry.orcaProject) {
          const repos = await this.projects.list()
          const matchingRepos = repos.filter((repo) => repo.id === entry.orcaProject.id)
          const project = matchingRepos.find(isLocalFolder)
          this.#context(entry.workItemId, entry)
          if (matchingRepos.length && project?.path !== workspace.workspacePath) {
            throw new Error('Orca 项目登记已变化，请重新预检')
          }
          if (project) {
            await this.projects.remove(project.id)
          }
        }
        result.status = 'cleaned'
        result.message = force
          ? '已归档并强制清理 worktree，记录、根目录文件和分支已保留'
          : '已归档并安全清理 worktree，记录、根目录文件和分支已保留'
        if (entry.iosCaches.length) {
          result.message = `已归档，已清理 ${inspections.length} 个 worktree 和 ${entry.iosCaches.length} 个 iOS 构建缓存`
        }
        if (entry.rootPlan) {
          const root = workspace.workspacePath
          const info = await lstat(root)
          const agents = await lstat(path.join(root, 'AGENTS.md'))
          if (
            (await realpath(root)) !== root ||
            !agents.isFile() ||
            JSON.stringify([info.dev, info.ino, agents.dev, agents.ino]) !==
              JSON.stringify(entry.rootPlan.identity)
          ) {
            throw new Error('Workspace 或原 AGENTS.md 已变化，请重新预检')
          }
          const names = await readdir(root)
          if (names.length !== 1 || names[0] !== 'AGENTS.md') {
            throw new Error(
              `根目录复查未通过：${names.filter((name) => name !== 'AGENTS.md').join('、') || '缺少 AGENTS.md'}`
            )
          }
          result.message = 'Workspace 已清理，根目录仅保留 AGENTS.md'
        }
        if (entry.orcaProject) {
          result.message += '；Orca 项目登记已移除'
        }
      } catch (error) {
        result.status = started ? 'failed' : 'skipped'
        result.message = `${started ? '部分目标可能已清理；' : ''}${message(error)}`
      }
      recordProgress(result)
    }
  }
}
