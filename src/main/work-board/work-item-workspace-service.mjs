import { randomUUID } from 'node:crypto'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { hasMediaPrep } from './workspace-media-prep.mjs'
import { removeWorkspaceWorkItemAgents, syncWorkspaceWorkItemAgents } from './workspace-agents.mjs'

import { workItemProjectName } from './work-item-project-name.mjs'

export { workItemProjectName }

export class WorkItemWorkspaceService {
  constructor({ workItems, workspaces }) {
    this.workItems = workItems
    this.workspaces = workspaces
  }

  getContext(id) {
    const { item } = this.workItems.getItem(id)
    // 已删除的环境保留关联标识，不把失联误报为尚未准备并自动新建。
    const exists = item.workspaceId && this.workspaces.store.getWorkspace(item.workspaceId)
    const workspace = exists ? this.workspaces.getWorkspace(item.workspaceId) : null
    if (workspace) {
      workspace.hasMediaPrep = hasMediaPrep(workspace)
      workspace.workspaceAvailable =
        workspace.workspaceAvailable &&
        workspace.repositories.every(
          (repository) =>
            repository.status !== 'ready' || isWorkspaceDirectory(repository.worktreePath)
        )
    }
    return { item, workspace }
  }

  getContextWorkspaceSummary(id) {
    const { workspace } = this.getContext(id)
    if (!workspace) {
      return null
    }
    const pick = (value, keys) =>
      Object.fromEntries(
        keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]])
      )
    return {
      ...pick(workspace, [
        'id',
        'workspacePath',
        'branchName',
        'status',
        'workspaceAvailable',
        'archivedAt',
        'androidSimulator',
        'iosSimulator',
        'simulatorError',
        'agentsError',
        'repositoryBases'
      ]),
      repositories: workspace.repositories.map((repository) =>
        pick(repository, [
          'repositoryId',
          'name',
          'remoteUrl',
          'defaultBranch',
          'sourcePath',
          'sourceType',
          'baseBranch',
          'baseCommit',
          'worktreePath',
          'branchName',
          'status',
          'error'
        ])
      )
    }
  }

  syncItem(item) {
    if (!item?.workspaceId || item.workspaceBinding !== 'exclusive') {
      return item
    }
    const workspace = this.workspaces.store.getWorkspace(item.workspaceId)
    if (!workspace) {
      return { ...item, contextSyncWarning: '关联的 Workspace 当前不可用' }
    }
    const result = syncWorkspaceWorkItemAgents(
      this.workspaces.getWorkspace(workspace.id),
      item,
      this.workspaces.config.roleRouting
    )
    return result.warning ? { ...item, contextSyncWarning: result.warning } : item
  }

  removeItem(item) {
    if (!item?.workspaceId || item.workspaceBinding !== 'exclusive') {
      return
    }
    const workspace = this.workspaces.store.getWorkspace(item.workspaceId)
    if (workspace) {
      removeWorkspaceWorkItemAgents(this.workspaces.getWorkspace(workspace.id))
    }
  }

  #assertVersion(id, value) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error('Work Item 版本无效，请重新读取后重试')
    }
    const { item } = this.workItems.getItem(id)
    return this.workItems.store.assertWorkspaceVersion(item.id, value)
  }

  async prepare(id, input) {
    const item = this.#assertVersion(id, input?.ifVersion)
    if (item.workspaceBinding === 'exclusive') {
      const context = this.getContext(item.id)
      context.item = this.syncItem(context.item)
      return context
    }
    if (this.workItems.store.db !== this.workspaces.store.db) {
      throw new Error('专属环境创建需要使用同一个本地数据库连接')
    }
    if (!Array.isArray(input?.repositories)) {
      throw new Error('仓库配置无效')
    }
    const repositories = input.repositories.map((entry) => {
      if (!entry || typeof entry.baseBranch !== 'string' || !entry.baseBranch.trim()) {
        throw new Error('请为每个仓库确认基准分支')
      }
      if (entry.reuseExistingBranch) {
        throw new Error('专属环境必须创建独立工作分支，不能复用其他工作项的分支')
      }
      return {
        repositoryId: entry.repositoryId,
        baseBranch: entry.baseBranch.trim(),
        branchName: entry.branchName
      }
    })
    // Workspace 路径与分支继续使用纯 ASCII 的编号和随机后缀，避免标题进入文件系统。
    const name = `${item.identifier.toLowerCase()}-${randomUUID().slice(0, 8)}`
    await this.workspaces.createWorkspace(
      {
        name,
        branchName: `codex/${name}`,
        repositories,
        resources: input?.resources,
        androidSimulator: input?.androidSimulator,
        iosSimulator: input?.iosSimulator
      },
      {
        allowEmpty: true,
        onCreated: (workspaceId) =>
          this.workItems.store.bindCreatedWorkspace(item.id, workspaceId, {
            ifVersion: item.version
          })
      }
    )
    const context = this.getContext(item.id)
    context.item = this.syncItem(context.item)
    return context
  }
}
