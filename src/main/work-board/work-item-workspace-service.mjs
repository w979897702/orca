import { effectiveDeliveryScope, requiresTracking } from '../../shared/work-items/delivery-scope.ts'
import {
  shouldUseMobileWorkflow,
  workflowStageInstruction
} from '../../shared/work-items/workflow-stages.ts'
import { directPath, isDirectWorkspace } from './direct-workspace.mjs'
import { randomUUID } from 'node:crypto'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { hasMediaPrep } from './workspace-media-prep.mjs'
import {
  refreshWorkItemBlock,
  removeWorkspaceWorkItemAgents,
  syncWorkspaceWorkItemAgents
} from './workspace-agents.mjs'

import { workItemProjectName } from './work-item-project-name.mjs'

export { workItemProjectName }

export class WorkItemWorkspaceService {
  constructor({ workItems, workspaces }) {
    this.workItems = workItems
    this.workspaces = workspaces
  }

  async startStage(id, input) {
    const { workspaces, workItems } = this
    const { stage } = input
    // 版本专用入口汇总分支和 PR 后才计次，通用启动不能替代。
    const started = workItems.setStage(id, input, (preset) => {
      if (preset === 'release') {
        throw new Error('版本总控请从桌面或手机的版本专用入口运行，以便汇总版本改动')
      }
    })
    let { workspace } = this.getContext(id)
    const scope = effectiveDeliveryScope(started.deliveryScope, workspace?.repositories)
    const mobileWorkflow = shouldUseMobileWorkflow(workspace?.repositories, scope)
    const tracking =
      mobileWorkflow &&
      requiresTracking(scope) &&
      (stage === 'tracking_review' || stage === 'tracking_implement')
        ? workspaces.trackingRepository()
        : undefined
    const mounted = workspace?.repositories.find((repo) => repo.name.toLowerCase() === 'tracking')
    let error
    if (
      tracking &&
      started.workspaceId &&
      workspace &&
      !started.directDirectory &&
      !isDirectWorkspace(workspace) &&
      !workspace.archivedAt &&
      mounted?.status !== 'ready'
    ) {
      try {
        if (!mounted) {
          await workspaces.addRepository(workspace.id, { repositoryId: tracking.id })
        }
        await workspaces.jobs.get(workspace.id)
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause)
      }
      const current = this.getContext(id)
      if (
        current.item.workspaceId !== started.workspaceId ||
        current.item.workflowStages[stage]?.updatedAt !== started.workflowStages[stage].updatedAt
      ) {
        throw new Error('领取 tracking 仓期间工作区或阶段已变化，请刷新任务中心。')
      }
      workspace = current.workspace
      const repo = workspace?.repositories.find((entry) => entry.repositoryId === tracking.id)
      if (!error && repo?.status !== 'ready') {
        error = repo?.error || repo?.status || '未找到工作区内的 tracking 仓库'
      }
    }
    const stageInstruction = workflowStageInstruction(started, stage, workspace, {
      sourcePath: tracking?.sourcePath,
      error,
      mobileWorkflow
    })
    return { ...started, stageInstruction }
  }

  changeMobileTodo(id, input, actor) {
    const { item, workspace } = this.getContext(id)
    if (workspace?.archivedAt || item.status === 'done' || item.status === 'canceled') {
      throw new Error('此工作项只读，无法修改待办')
    }
    if (input.action === 'create') {
      const { requestId, title } = input
      this.workItems.changeTodoDraft(id, { action: 'save', requestId, title }, actor)
      this.workItems.changeTodo(id, input, actor)
      this.workItems.changeTodoDraft(id, { action: 'acknowledge', requestId }, actor)
    } else {
      this.workItems.changeTodo(id, input, actor)
    }
    return this.workItems.listTodos(id)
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

  refreshAgents(id) {
    const { workItems, workspaces } = this
    try {
      const { item } = workItems.getItem(id)
      if (['done', 'canceled'].includes(item.status) || item.workspaceBinding !== 'exclusive') {
        return
      }
      const workspace = workspaces.store.getWorkspace(item.workspaceId)
      if (
        !workspace ||
        workspace.archivedAt ||
        workspace.status !== 'ready' ||
        isDirectWorkspace(workspace)
      ) {
        return
      }
      if (directPath(workspace.workspacePath) !== workspace.workspacePath) {
        throw new Error('工作区根目录已变化')
      }
      refreshWorkItemBlock(workspace, item, workspaces.config.roleRouting)
    } catch (error) {
      console.warn(`工作项 ${id} 刷新 AGENTS.md 失败`, error)
    }
  }

  syncItem(item, stage) {
    if (!item?.workspaceId || item.workspaceBinding !== 'exclusive') {
      return item
    }
    const workspace = this.workspaces.store.getWorkspace(item.workspaceId)
    if (!workspace) {
      return { ...item, contextSyncWarning: '关联的 Workspace 当前不可用' }
    }
    if (isDirectWorkspace(workspace)) {
      return item
    }
    const context = this.workspaces.getWorkspace(workspace.id)
    const scope = effectiveDeliveryScope(item.deliveryScope, context.repositories)
    const result = syncWorkspaceWorkItemAgents(
      context,
      item,
      this.workspaces.config.roleRouting,
      ['implement', 'feature_test'].includes(stage) ||
        !shouldUseMobileWorkflow(context.repositories, scope)
        ? undefined
        : this.workspaces.trackingRepository()?.sourcePath
    )
    return result.warning ? { ...item, contextSyncWarning: result.warning } : item
  }

  removeItem(item) {
    if (!item?.workspaceId || item.workspaceBinding !== 'exclusive') {
      return
    }
    const workspace = this.workspaces.store.getWorkspace(item.workspaceId)
    if (workspace && !isDirectWorkspace(workspace)) {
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

  bindDirectDirectory(id, directory, { ifVersion }) {
    const workspacePath = directPath(directory)
    const store = this.workItems.store
    return store.transaction(() => {
      const item = this.#assertVersion(id, ifVersion)
      const existing = store.db
        .prepare('SELECT id, branch_name FROM workspaces WHERE workspace_path = ?')
        .get(workspacePath)
      const workspaceId = existing?.id ?? randomUUID()
      if (existing) {
        const owner = store.db
          .prepare(
            'SELECT identifier FROM work_items WHERE workspace_id = ? AND deleted_at IS NULL'
          )
          .get(workspaceId)
        if (owner || existing.branch_name !== '') {
          throw new Error(`目录已绑定到 ${owner?.identifier ?? '专属 Workspace'}：${workspacePath}`)
        }
        store.db
          .prepare('DELETE FROM work_item_workspace_owners WHERE workspace_id = ?')
          .run(workspaceId)
        store.db
          .prepare(
            "UPDATE workspaces SET name = ?, status = 'ready', archived_at = NULL, updated_at = ? WHERE id = ?"
          )
          .run(item.title, new Date().toISOString(), workspaceId)
      } else {
        const now = new Date().toISOString()
        store.db
          .prepare(
            "INSERT INTO workspaces (id, name, branch_name, workspace_path, status, created_at, updated_at) VALUES (?, ?, '', ?, 'ready', ?, ?)"
          )
          .run(workspaceId, item.title, workspacePath, now, now)
      }
      return store.bindCreatedWorkspace(item.id, workspaceId, { ifVersion })
    })
  }

  preview({ groupName, repositoryIds, workItemId }) {
    const context = workItemId ? this.getContext(workItemId) : null
    return this.workspaces.repositories.preview(
      repositoryIds.map((repositoryId) => ({ repositoryId })),
      {
        groupName: context ? context.item.groupName : groupName,
        workspace: context?.workspace
      }
    )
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
      if (
        !entry ||
        (entry.baseBranch !== undefined &&
          (typeof entry.baseBranch !== 'string' || !entry.baseBranch.trim()))
      ) {
        throw new Error('请为每个仓库确认基准分支')
      }
      if (entry.reuseExistingBranch) {
        throw new Error('专属环境必须创建独立工作分支，不能复用其他工作项的分支')
      }
      return {
        repositoryId: entry.repositoryId,
        baseBranch: entry.baseBranch?.trim(),
        branchName: entry.branchName
      }
    })
    // Workspace 路径与分支继续使用纯 ASCII 的编号和随机后缀，避免标题进入文件系统。
    const name = `${item.identifier.toLowerCase()}-${randomUUID().slice(0, 8)}`
    const created = await this.workspaces.createWorkspace(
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
        groupName: item.groupName,
        onCreated: (workspaceId) =>
          this.workItems.store.bindCreatedWorkspace(item.id, workspaceId, {
            ifVersion: item.version
          })
      }
    )
    const context = this.getContext(item.id)
    if (context.workspace) {
      context.workspace.baseResolutions = created.baseResolutions
    }
    context.item = this.syncItem(context.item)
    return context
  }
}
