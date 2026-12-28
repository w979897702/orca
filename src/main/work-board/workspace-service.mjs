import { shouldUseMobileWorkflow } from '../../shared/work-items/workflow-stages.ts'
import { WorkspaceRepositories } from './workspace-repositories.mjs'
import { workspaceDeliveryScope, workspaceOwner } from './work-item-row.mjs'
import { assertManagedDirectory, isDirectWorkspace } from './direct-workspace.mjs'
import {
  maxWorkspaceResources,
  maxResourceNameLength
} from '../../shared/work-items/workspace-limits.ts'
import { createDeviceLeaseClient } from './device-lease-client.mjs'
import { removeUnregisteredDevices } from './device-pool.mjs'
import { normalizeLocalConfig, saveSimulatorSettings } from './local-config.mjs'
import { releaseManagementReader } from './release-management.mjs'
import { mapWithConcurrency } from '../../shared/concurrency/map-with-concurrency.ts'
import {
  worktreeProblem,
  isRepairableWorktree,
  inspectWorkspaceRecord
} from './workspace-worktree-inspection.mjs'
import {
  archiveWorkspace,
  restoreWorkspace,
  removeWorkspaceWorktree,
  recordCleanedWorktree,
  cleanupWorkspace,
  cleanupArchivedWorkspaces,
  deleteWorkspace
} from './workspace-archive.mjs'
import { retryWorkspace, scheduleProvision } from './workspace-provision.mjs'
import { isWorkspaceDirectory } from './workspace-directory.mjs'

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, realpath, rmdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { GitWorkspace, repositoryFolderName, workspaceFolderName } from './git-workspace.mjs'
import { syncWorkspaceAgents } from './workspace-agents.mjs'

const MAX_WORKSPACE_NAME = 160
const MAX_REPOSITORY_NAME = 80

function expandHome(value) {
  if (value === '~') {
    return os.homedir()
  }
  if (value.startsWith('~/')) {
    return path.join(os.homedir(), value.slice(2))
  }
  return value
}

function normalizeText(value, label, maximum) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label}必须为 1 到 ${maximum} 个字符`)
  }
  return normalized
}

function normalizeSimulator(localConfig, value, platform, current = null) {
  if (value === current) {
    return current
  }
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new Error('模拟器标识必须为字符串')
  }
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized) {
    return null
  }
  const options = localConfig.simulators[platform]
  if (!options.includes(normalized)) {
    throw new Error(`${platform === 'android' ? 'Android' : 'iOS'} 模拟器无效`)
  }
  return normalized
}

function normalizeResources(value) {
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value) || value.length > maxWorkspaceResources) {
    throw new Error(`资料链接最多 ${maxWorkspaceResources} 条`)
  }
  return value.map((item, index) => {
    const name = normalizeText(item?.name, `第 ${index + 1} 条资料名称`, maxResourceNameLength)
    const rawUrl = typeof item?.url === 'string' ? item.url.trim() : ''
    let url
    try {
      url = new URL(rawUrl)
    } catch {
      throw new Error(`${name} 不是有效 URL`)
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error(`${name} 只支持 HTTP 或 HTTPS`)
    }
    return { id: typeof item?.id === 'string' ? item.id : randomUUID(), name, url: url.href }
  })
}

function normalizeSlug(value) {
  return (
    String(value || '')
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || 'workspace'
  )
}

function normalizeWorkspaceRoot(value) {
  const normalized = path.resolve(expandHome(String(value || '').trim()))
  if (
    !path.isAbsolute(normalized) ||
    normalized === path.parse(normalized).root ||
    normalized === path.resolve(os.homedir())
  ) {
    throw new Error('Workspace 根目录必须是主目录之外的具体绝对路径')
  }
  return normalized
}

function assertUniqueRepositoryName(store, name, excludedId = null) {
  if (
    store
      .listRepositories()
      .some(
        (repository) =>
          repository.id !== excludedId && repository.name.toLowerCase() === name.toLowerCase()
      )
  ) {
    throw new Error(`仓库名称已存在：${name}`)
  }
}

function workspaceRepositoryLink(repository, workspacePath, defaultBranch, existing) {
  const folder = repositoryFolderName(repository.name, repository.id)
  const worktreePath = path.join(workspacePath, folder)
  if (existing.some((entry) => entry.worktreePath === worktreePath)) {
    throw new Error(`仓库目录名冲突：${folder}，请调整展示名称`)
  }
  const sharedSource = existing.some((entry) => entry.sourcePath === repository.sourcePath)
  const suffix = normalizeSlug(folder)
  const aliasBranch = `${defaultBranch.slice(0, 119 - suffix.length)}-${suffix}`
  return {
    repositoryId: repository.id,
    baseBranch: repository.baseBranch,
    worktreePath,
    sourcePath: repository.sourcePath,
    branchName: repository.branchName || (sharedSource ? aliasBranch : defaultBranch)
  }
}

// Git worktree 的 .git 文件与登记目录互相指向，目录存在不代表 worktree 可用。
export class WorkspaceService {
  constructor({
    store,
    items,
    config,
    calendar,
    git = new GitWorkspace({
      cacheRoot: path.join(path.dirname(store.databasePath), 'repositories')
    })
  } = {}) {
    this.store = store
    this.items = items
    this.deviceLease = createDeviceLeaseClient(store)
    this.git = git
    this.repositories = new WorkspaceRepositories(store, git, calendar)
    this.config = config
    this.jobs = new Map()
    this.releaseEnabled = releaseManagementReader(store)
  }

  getSettings() {
    const settings = this.store.getSettings()
    return {
      simulators: this.config.simulators,
      simulatorColors: this.config.simulatorColors,
      homeDirectory: os.homedir(),
      workspaceRoot: settings.workspace_root,
      releaseManagementEnabled: this.releaseEnabled(settings.release_management_enabled),
      autoTrustWorkspaces: settings.auto_trust_workspaces === 'true',
      autoTrustNativeProjects: settings.auto_trust_native_projects === 'true'
    }
  }

  async updateSimulators(settings) {
    const filename = path.join(path.dirname(this.store.databasePath), 'local-config.json')
    const { simulators, simulatorColors } = normalizeLocalConfig(settings)
    await removeUnregisteredDevices(this.deviceLease, this.config, simulators)
    saveSimulatorSettings(filename, { simulators, simulatorColors })
    Object.assign(this.config, { simulators, simulatorColors })
    return this.getSettings()
  }

  async updateSettings({
    workspaceRoot,
    releaseManagementEnabled,
    autoTrustWorkspaces,
    autoTrustNativeProjects
  }) {
    if (releaseManagementEnabled !== undefined && typeof releaseManagementEnabled !== 'boolean') {
      throw new Error('版本管理设置必须为布尔值')
    }
    if (autoTrustWorkspaces !== undefined && typeof autoTrustWorkspaces !== 'boolean') {
      throw new Error('自动信任设置必须为布尔值')
    }
    if (autoTrustNativeProjects !== undefined && typeof autoTrustNativeProjects !== 'boolean') {
      throw new Error('手动项目信任设置必须为布尔值')
    }
    if (workspaceRoot !== undefined) {
      const normalized = normalizeWorkspaceRoot(workspaceRoot)
      await mkdir(normalized, { recursive: true })
      this.store.setWorkspaceRoot(await realpath(normalized))
    }
    if (releaseManagementEnabled !== undefined) {
      this.store.setReleaseManagementEnabled(releaseManagementEnabled)
    }
    if (autoTrustWorkspaces !== undefined) {
      this.store.setAutoTrustWorkspaces(autoTrustWorkspaces)
    }
    if (autoTrustNativeProjects !== undefined) {
      this.store.setAutoTrustNativeProjects(autoTrustNativeProjects)
    }
    return this.getSettings()
  }

  listRepositories() {
    return this.store.listRepositories()
  }

  trackingRepository() {
    return this.listRepositories().find((repo) => repo.name.toLowerCase() === 'tracking')
  }

  async importLocalRepository(input) {
    const inspected = await this.git.inspectLocalRepository(input?.localPath)
    const sameRemote = this.store
      .listRepositories()
      .filter((entry) => entry.remoteUrl === inspected.remoteUrl)
    if (
      sameRemote.length &&
      !sameRemote.some((entry) => entry.sourcePath === inspected.sourcePath)
    ) {
      throw new Error(
        `其他本地路径已登记此远端：${sameRemote.map((entry) => entry.name).join('、')}；请先核对`
      )
    }
    const name = normalizeText(input?.name || inspected.name, '仓库名称', MAX_REPOSITORY_NAME)
    assertUniqueRepositoryName(this.store, name)
    const defaultBranch = await this.git.validateBranchName(
      input?.defaultBranch || inspected.defaultBranch
    )
    return this.store.createRepository({
      id: randomUUID(),
      name,
      remoteUrl: inspected.remoteUrl,
      defaultBranch,
      sourcePath: inspected.sourcePath,
      sourceType: 'local'
    })
  }

  async addRemoteRepository(input) {
    const name = normalizeText(input?.name, '仓库名称', MAX_REPOSITORY_NAME)
    assertUniqueRepositoryName(this.store, name)
    const remoteUrl = normalizeText(input?.remoteUrl, '远端 Git URL', 2_048)
    const id = randomUUID()
    const sourcePath = await this.git.createManagedRepository({ id, remoteUrl })
    const inspected = await this.git.inspectLocalRepository(sourcePath)
    const defaultBranch = await this.git.validateBranchName(
      input?.defaultBranch || inspected.defaultBranch
    )
    return this.store.createRepository({
      id,
      name,
      remoteUrl: inspected.remoteUrl,
      defaultBranch,
      sourcePath,
      sourceType: 'managed'
    })
  }

  async updateRepository(id, input) {
    const existing = this.store.getRepository(id)
    if (!existing) {
      throw new Error('仓库不存在')
    }
    const name = normalizeText(input?.name, '仓库名称', MAX_REPOSITORY_NAME)
    assertUniqueRepositoryName(this.store, name, id)
    const defaultBranch = await this.git.validateBranchName(input?.defaultBranch)
    const repository = this.store.updateRepository(id, { name, defaultBranch })
    this.#backfillAgents()
    return repository
  }

  async listWorkspaces() {
    const active = this.store.listWorkspaces({ archived: false })
    const archived = this.store.listWorkspaces({ archived: true })
    return {
      active: await mapWithConcurrency(active, 2, inspectWorkspaceRecord),
      archived: await mapWithConcurrency(archived, 2, inspectWorkspaceRecord)
    }
  }

  getWorkspace(id) {
    return this.decorate(this.getWorkspaceRecord(id))
  }

  // 清理路径由 Git 异步核验，读取版本和归属时无需同步遍历每个 .git。
  getWorkspaceRecord(id) {
    const workspace = this.store.getWorkspace(id)
    if (!workspace) {
      throw new Error('Workspace 不存在')
    }
    return workspace
  }

  decorate(workspace) {
    const repositories = workspace.repositories.map((repository) => {
      const problem =
        repository.status === 'ready' || (repository.status === 'failed' && repository.baseCommit)
          ? worktreeProblem(repository)
          : null
      return problem
        ? {
            ...repository,
            status: 'failed',
            recordedError: repository.error,
            worktreeProblem: problem,
            worktreeRepairable: isRepairableWorktree(repository),
            error: repository.error ? `${repository.error}；${problem}` : problem
          }
        : repository
    })
    return {
      ...workspace,
      repositories,
      status:
        !workspace.archivedAt && repositories.some((repository) => repository.worktreeProblem)
          ? 'error'
          : workspace.status,
      workspaceAvailable:
        isWorkspaceDirectory(workspace.workspacePath) &&
        !repositories.some((repository) => repository.worktreeProblem)
    }
  }

  #nextWorkspaceId(name) {
    const base = normalizeSlug(name)
    if (!this.store.isWorkspaceIdTaken(base)) {
      return base
    }
    for (let index = 2; index < 10_000; index += 1) {
      const candidate = `${base}-${index}`
      if (!this.store.isWorkspaceIdTaken(candidate)) {
        return candidate
      }
    }
    throw new Error('无法生成唯一 Workspace ID')
  }

  async createWorkspace(input, { onCreated, allowEmpty = false, groupName } = {}) {
    const name = normalizeText(input?.name, 'Workspace 名称', MAX_WORKSPACE_NAME)
    const { repositories, resolutions } = await this.repositories.resolve(input?.repositories, {
      allowEmpty,
      groupName
    })
    const resources = normalizeResources(input?.resources)
    const id = this.#nextWorkspaceId(name)
    const branchName = await this.git.validateBranchName(input?.branchName || `feat/${id}`)
    const androidSimulator = normalizeSimulator(this.config, input?.androidSimulator, 'android')
    const iosSimulator = normalizeSimulator(this.config, input?.iosSimulator, 'ios')
    const workspaceRoot = normalizeWorkspaceRoot(this.store.getSettings().workspace_root)
    await mkdir(workspaceRoot, { recursive: true })
    const workspacePath = path.join(await realpath(workspaceRoot), workspaceFolderName(id))
    if (existsSync(workspacePath)) {
      throw new Error(`Workspace 目录已存在：${workspacePath}`)
    }
    const links = []
    for (const repository of repositories) {
      links.push(workspaceRepositoryLink(repository, workspacePath, branchName, links))
    }
    await mkdir(workspacePath, { recursive: false })
    let workspace
    try {
      workspace = this.store.createWorkspace(
        { id, name, branchName, workspacePath, androidSimulator, iosSimulator },
        links,
        resources,
        { onCreated }
      )
    } catch (error) {
      // 此时尚未准备仓库，只能移除本次创建的空目录；出现外部写入时保留现场。
      try {
        await rmdir(workspacePath)
      } catch (cleanupError) {
        if (cleanupError?.code !== 'ENOENT') {
          error.message += `；新建目录已保留，请检查：${workspacePath}`
        }
      }
      throw error
    }
    this.syncAgents(workspace.id)
    if (repositories.length) {
      this.#scheduleProvision(workspace.id, repositories)
    } else {
      this.store.refreshWorkspaceStatus(workspace.id)
    }
    return { ...this.getWorkspace(workspace.id), baseResolutions: resolutions }
  }

  async updateWorkspace(id, input) {
    const current = this.getWorkspace(id)
    if (current.archivedAt) {
      throw new Error('已归档 Workspace 不能编辑，请先恢复')
    }
    this.store.updateWorkspace(id, {
      name: normalizeText(
        input?.name === undefined ? current.name : input.name,
        'Workspace 名称',
        MAX_WORKSPACE_NAME
      ),
      androidSimulator: normalizeSimulator(
        this.config,
        input?.androidSimulator === undefined ? current.androidSimulator : input.androidSimulator,
        'android',
        current.androidSimulator
      ),
      iosSimulator: normalizeSimulator(
        this.config,
        input?.iosSimulator === undefined ? current.iosSimulator : input.iosSimulator,
        'ios',
        current.iosSimulator
      ),
      resources: normalizeResources(
        input?.resources === undefined ? current.resources : input.resources
      )
    })
    this.syncAgents(id)
    return this.getWorkspace(id)
  }

  moveWorkspace(id, input) {
    const workspace = this.getWorkspace(id)
    const beforeWorkspaceId = input?.beforeWorkspaceId
    if (beforeWorkspaceId !== null && typeof beforeWorkspaceId !== 'string') {
      throw new Error('排序目标无效')
    }
    if (beforeWorkspaceId === id) {
      return workspace
    }
    if (beforeWorkspaceId !== null) {
      const target = this.getWorkspace(beforeWorkspaceId)
      if (Boolean(target.archivedAt) !== Boolean(workspace.archivedAt)) {
        throw new Error('不能跨未归档与已归档分区排序')
      }
    }
    return this.decorate(this.store.moveWorkspace(id, beforeWorkspaceId))
  }

  async addRepository(id, input) {
    const workspace = this.getWorkspace(id)
    assertManagedDirectory(workspace)
    if (workspace.archivedAt) {
      throw new Error('已归档 Workspace 不能添加仓库')
    }
    const groupName = workspaceOwner(this.store.db, id)?.group_name
    const {
      repositories: [repository],
      resolutions
    } = await this.repositories.resolve([input], { workspace, groupName })
    const current = this.getWorkspace(id)
    if (
      current.archivedAt ||
      groupName !== workspaceOwner(this.store.db, id)?.group_name ||
      current.repositoryBases.find((base) => base.repositoryId === repository.id)?.baseBranch !==
        workspace.repositoryBases.find((base) => base.repositoryId === repository.id)?.baseBranch
    ) {
      throw new Error('工作区或版本已变化，请刷新后重新选择基准分支')
    }
    const linked = current.repositories.find((item) => item.repositoryId === repository.id)
    if (linked?.status === 'cleaned') {
      if (
        (input.baseBranch && input.baseBranch !== linked.baseBranch) ||
        (input.branchName && input.branchName !== (linked.branchName ?? workspace.branchName))
      ) {
        throw new Error('已清理的仓库只能恢复原工作分支')
      }
      const restored = await this.retryWorkspace(id, {
        repositoryIds: [repository.id],
        reuseExistingBranches: [repository.id]
      })
      return { ...restored, baseResolutions: resolutions }
    }
    if (linked) {
      throw new Error('仓库已在 Workspace 中')
    }
    const existing = current.repositories
    const link = workspaceRepositoryLink(
      repository,
      workspace.workspacePath,
      workspace.branchName,
      existing
    )
    this.#changeRepositories(id, () => this.store.addWorkspaceRepository(id, link))
    this.#scheduleProvision(id, [repository])
    return { ...this.getWorkspace(id), baseResolutions: resolutions }
  }

  async createRepositoryBranch(id, repositoryId, branchName) {
    const workspace = this.getWorkspace(id)
    if (workspace.archivedAt || this.jobs.has(id)) {
      throw new Error('Workspace 已归档或正在准备')
    }
    const repository = workspace.repositories.find((entry) => entry.repositoryId === repositoryId)
    if (!repository || repository.status !== 'ready') {
      throw new Error('目标仓库尚未就绪')
    }
    const job = (async () => {
      const branch = await this.git.createBranch({
        repository,
        branchName,
        workspacePath: workspace.workspacePath
      })
      this.store.setWorkspaceRepositoryBranch(id, repositoryId, branch)
      this.syncAgents(id)
      return this.getWorkspace(id)
    })()
    this.jobs.set(id, job)
    try {
      return await job
    } finally {
      if (this.jobs.get(id) === job) {
        this.jobs.delete(id)
      }
    }
  }

  async setRepositoryBase(id, repositoryId, baseBranch) {
    const workspace = this.getWorkspace(id)
    if (workspace.archivedAt) {
      throw new Error('已归档 Workspace 不能修改基准分支')
    }
    if (!this.store.getRepository(repositoryId)) {
      throw new Error('仓库不存在')
    }
    if (this.jobs.has(id)) {
      throw new Error('Workspace 正在准备，请稍后修改基准分支')
    }
    const branch = await this.git.validateBranchName(baseBranch)
    this.store.setWorkspaceRepositoryBase(id, repositoryId, branch)
    this.syncAgents(id)
    return this.getWorkspace(id)
  }

  async removeRepository(id, repositoryId) {
    const workspace = this.getWorkspace(id)
    const repository = workspace.repositories.find((item) => item.repositoryId === repositoryId)
    if (!repository) {
      throw new Error('Workspace 仓库不存在')
    }
    if (workspace.repositories.length === 1) {
      throw new Error('Workspace 至少保留一个仓库')
    }
    if (repository.status !== 'cleaned') {
      const inspection = await this.git.inspectCleanup({
        repository,
        branchName: workspace.branchName,
        worktreePath: repository.worktreePath,
        workspacePath: workspace.workspacePath
      })
      await this.removeWorkspaceWorktree(id, repository, inspection)
    }
    this.#changeRepositories(id, () => this.store.removeWorkspaceRepository(id, repositoryId))
    return this.getWorkspace(id)
  }

  #changeRepositories(id, change) {
    const item = this.store.transaction(() => this.items.syncRepositoryStages(change()))
    this.syncAgents(id, item)
  }

  retryWorkspace(...args) {
    assertManagedDirectory(this.getWorkspace(args[0]))
    return retryWorkspace(this, ...args)
  }

  #scheduleProvision(...args) {
    return scheduleProvision(this, ...args)
  }

  async archiveWorkspace(...args) {
    return await archiveWorkspace(this, ...args)
  }

  restoreWorkspace(...args) {
    return restoreWorkspace(this, ...args)
  }

  removeWorkspaceWorktree(...args) {
    return removeWorkspaceWorktree(this, ...args)
  }

  recordCleanedWorktree(...args) {
    return recordCleanedWorktree(this, ...args)
  }

  cleanupWorkspace(...args) {
    return cleanupWorkspace(this, ...args)
  }

  cleanupArchivedWorkspaces(...args) {
    return cleanupArchivedWorkspaces(this, ...args)
  }

  deleteWorkspace(...args) {
    return deleteWorkspace(this, ...args)
  }

  syncAgents(id, item) {
    const workspace = this.store.getWorkspace(id)
    if (!workspace || isDirectWorkspace(workspace)) {
      return
    }
    const scope = item?.deliveryScope ?? workspaceDeliveryScope(this.store.db, id)
    const result = syncWorkspaceAgents(
      workspace,
      scope,
      shouldUseMobileWorkflow(workspace.repositories, scope)
        ? this.trackingRepository()?.sourcePath
        : undefined,
      item,
      this.config.roleRouting
    )
    this.store.setWorkspaceAgentsError(id, result.warning)
  }

  #backfillAgents() {
    for (const workspace of this.store.listWorkspaces()) {
      this.syncAgents(workspace.id)
    }
  }
}
