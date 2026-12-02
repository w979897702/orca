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
