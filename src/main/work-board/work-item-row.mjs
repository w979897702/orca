import { parseWorkflowState } from '../../shared/work-items/workflow-delivery.ts'

// 旧库的 CHECK 只允许两种预设。扩展预设写入既有阶段元数据，旧客户端按日常小改读取。
export function storedPreset(preset) {
  return preset === 'release' ? 'quick_fix' : preset
}

export function rowPreset(row, meta = JSON.parse(row.workflow_stages_json).$meta) {
  return meta?.workflowPreset === 'release' ? 'release' : row.workflow_preset
}

export function stageContext(db, row, stages, workflowPreset = rowPreset(row, stages.$meta)) {
  const deliveryScope = stages.$meta?.deliveryScope
  const repos =
    deliveryScope === 'custom' && row.workspace_id
      ? db
          .prepare(`SELECT r.name FROM workspace_repositories wr JOIN repositories r ON r.id=wr.repository_id
        WHERE wr.workspace_id=?`)
          .all(row.workspace_id)
          .map((repo) => repo.name)
      : []
  return { workflowPreset, deliveryScope, workflowStages: stages, repos }
}

export function mapItem(row, threadIds = [], workspaceBinding = 'none') {
  if (!row) {
    return null
  }
  const item = {
    id: row.id,
    identifier: row.identifier,
    title: row.title,
    description: row.description || '',
    status: row.status,
    priority: row.priority,
    assignee: row.assignee,
    workflowPreset: row.workflow_preset,
    ...parseWorkflowState(row.workflow_stages_json),
    crossReviewMode: row.cross_review_mode,
    groupName: row.group_name,
    workspaceId: row.workspace_id,
    workspaceBinding,
    threadIds,
    sortOrder: Number(row.sort_order),
    version: Number(row.version),
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  return item
}

export function currentItemContext(item, callerThreadId) {
  return {
    status: item.status,
    version: item.version,
    workspaceBinding: item.workspaceBinding,
    workflowPreset: item.workflowPreset,
    workflowStages: item.workflowStages,
    deliveryScope: item.deliveryScope,
    autoPilotUntil: item.autoPilotUntil,
    deliverySummary: item.deliverySummary,
    crossReviewMode: item.crossReviewMode,
    blockedBy: item.blockedBy,
    execution: {
      bindingScope: 'caller',
      callerThreadId: callerThreadId || null,
      bindingCount: item.execution.bindings.length,
      binding: item.execution.bindings.find((entry) => entry.threadId === callerThreadId) || null
    }
  }
}

export function workspaceOwner(db, id) {
  return db
    .prepare(`
        SELECT i.id, i.workflow_stages_json, i.group_name FROM work_item_workspace_owners o
        JOIN work_items i ON i.id = o.work_item_id AND i.workspace_id = o.workspace_id
        WHERE o.workspace_id = ? AND i.deleted_at IS NULL
      `)
    .get(id)
}

export function workspaceDeliveryScope(db, id) {
  const row = workspaceOwner(db, id)
  return row && parseWorkflowState(row.workflow_stages_json).deliveryScope
}
