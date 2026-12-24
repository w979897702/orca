import { assertManagedDirectory } from './direct-workspace.mjs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import {
  inspectIosBuildCaches,
  removeIosBuildCache,
  verifyIosBuildCache
} from './ios-build-cache.mjs'

import { pruneArtifacts } from './work-build-artifacts.mjs'
import { assertUnshared, listShells, workspaceShell, removeShell } from './workspace-shells.mjs'
import { assertPushed, expiredWork } from './work-reclaim.mjs'

import { buildPreview, identity, isLocalFolder, message } from './work-cleanup-preview.mjs'
export class WorkItemCleanupService {
  constructor({ workItems, workspaces, projects, assertIdle }) {
    this.assertIdle = assertIdle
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

  async reclaim(item) {
    if (this.busy || this.inspecting || !expiredWork(item)) {
      return
    }
    this.busy = true
    try {
      const { workspace } = this.#context(item.id)
      const expected = {
        version: item.version,
        workspaceId: item.workspaceId,
        identity: identity(workspace)
      }
      const check = () => {
        const current = this.#context(item.id, expected)
        if (!expiredWork(current.item)) {
          throw new Error('完成时间已变化')
        }
        assertUnshared(this.workspaces.store, current.workspace)
        return current
      }
      const idle = async () => {
        await this.assertIdle(check().item, workspace)
        check()
      }
      await idle()
      if (
        !(await this.workspaces.git.inspectWorkspaceDirectory({
          ...workspace,
          workspaceRoot: this.workspaces.store.getSettings().workspace_root
        }))
      ) {
        return
      }
      const inspections = await this.#inspect(workspace)
      if (!inspections.length) {
        return
      }
      const caches = []
      for (const { repository, inspection } of inspections) {
        if (inspection.missing || repository.status !== 'ready') {
          throw new Error('仓库状态异常')
        }
        await assertPushed(repository, true)
        for (const cache of await inspectIosBuildCaches(repository, workspace.workspacePath)) {
          if (cache.reason) {
            throw new Error(cache.reason)
          }
          caches.push(cache)
        }
      }
      await idle()
      await this.workspaces.archiveWorkspace(workspace.id)
      for (const { repository, inspection } of inspections) {
        await assertPushed(repository, true)
        await idle()
        await this.workspaces.removeWorkspaceWorktree(workspace.id, repository, inspection, {
          beforeRemove: idle
        })
      }
      for (const cache of caches) {
        await removeIosBuildCache(cache, workspace, check)
      }
      check()
      const shell = workspaceShell(this.workspaces, workspace.workspacePath)
      if (shell) {
        removeShell(this.workspaces, shell)
      }
      return { worktrees: inspections.length, caches: caches.length, shell: Boolean(shell) }
    } finally {
      this.busy = false
    }
  }

  async sweepShells() {
    if (this.busy || this.inspecting) {
      return []
    }
    this.busy = true
    const results = []
    try {
      for (const shell of listShells(this.workspaces)) {
        try {
          await this.#clearShell(shell)
          results.push({ id: shell.id, status: 'cleaned' })
        } catch (error) {
          results.push({ id: shell.id, status: 'skipped', reason: message(error) })
        }
      }
      return results
    } finally {
      this.busy = false
    }
  }

  async #clearShell(shell) {
    const owner = this.db.prepare('SELECT id FROM work_items WHERE workspace_id=?').get(shell.id)
    const item = owner ? this.workItems.getItem(owner.id).item : {}
    await this.assertIdle(item, { ...shell, repositories: [] })
    removeShell(this.workspaces, shell)
  }

  async preview(input = {}) {
    if (input.mode === 'usage') {
      return this.#buildPreview(input)
    }
    if (this.inspecting) {
      throw new Error('正在预检，请稍后重试')
    }
    this.inspecting = true
    try {
      return await this.#buildPreview(input)
    } finally {
      this.inspecting = false
    }
  }

  #buildPreview(input) {
    return buildPreview(
      {
        workspaces: this.workspaces,
        workItems: this.workItems,
        projects: this.projects,
        previews: this.previews,
        busy: this.busy,
        context: this.#context.bind(this),
        inspect: this.#inspect.bind(this)
      },
      input
    )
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
    const selection = JSON.stringify([
      input.mode ?? 'full',
      [...new Set(input.forceWorkspaceIds)].sort()
    ])
    const existing = this.jobs.get(input.previewId)
    if (existing) {
      if (existing.selection !== selection) {
        throw new Error('此预检已提交，不能更换强制清理选择')
      }
      return this.getJob(input.previewId)
    }
    if (this.busy || this.inspecting) {
      throw new Error('正在预检或清理，请稍后提交')
    }
    const preview = this.previews.get(input?.previewId)
    if (!preview || preview.expiresAt <= Date.now()) {
      throw new Error('预检已过期或已使用，请先核对结果并重新预检')
    }
    const mode = input.mode ?? 'full'
    if (mode === 'shells' && preview.mode === 'full' && preview.shells.length) {
      if (input.forceWorkspaceIds.length) {
        throw new Error('清理空壳目录不允许强制删除')
      }
      preview.entries = preview.shells.map((shell) => ({
        workspaceId: shell.id,
        identifier: shell.id,
        status: 'ready',
        shell
      }))
    } else if (mode !== preview.mode || mode === 'overview') {
      throw new Error('操作与预览不符')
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
      if (preview.mode === 'cache') {
        result.skipped = entry.skippedArtifacts
      }
      if (entry.status === 'skipped' || (['dirty', 'residual'].includes(entry.status) && !force)) {
        recordProgress(result)
        continue
      }
      let started = false
      try {
        if (entry.shell) {
          await this.#clearShell(entry.shell)
          recordProgress({ ...result, status: 'cleaned', message: '已移除空壳目录' })
          continue
        }
        if (preview.mode === 'cache') {
          const current = () => {
            const state = this.#context(entry.workItemId, entry, { requireDone: false })
            if (
              state.workspace.repositories.some((r, i) => r.status !== entry.repositoryStates[i])
            ) {
              throw new Error('仓库状态已变化，请重新预览')
            }
            return state
          }
          const { workspace } = current()
          const detail = await pruneArtifacts(this.workspaces, workspace, entry, current)
          recordProgress({
            ...result,
            ...detail,
            status: detail.removed.length ? 'cleaned' : 'skipped',
            message: detail.skipped[0]?.reason ?? '已清理构建产物'
          })
          continue
        }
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
            const shell = workspaceShell(this.workspaces, workspace.workspacePath)
            if (shell) {
              removeShell(this.workspaces, shell)
            }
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
        const shell = workspaceShell(this.workspaces, workspace.workspacePath)
        if (shell) {
          removeShell(this.workspaces, shell)
          result.message = '已清理环境和空壳目录，保留工作记录和分支'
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
