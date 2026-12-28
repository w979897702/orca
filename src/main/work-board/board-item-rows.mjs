import { parseWorkflowState } from '../../shared/work-items/workflow-delivery.ts'
import { mapItem } from './work-item-row.mjs'

const order = `ORDER BY CASE status WHEN 'todo' THEN 0 WHEN 'in_progress' THEN 1
  WHEN 'in_review' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END,
  CASE WHEN status IN ('done','canceled') THEN updated_at END DESC,
  CASE WHEN status IN ('done','canceled') THEN created_at END DESC,
  CASE WHEN status IN ('done','canceled') THEN id END DESC,
  sort_order, created_at, id`

// 预检无需加载附件、会话历史及上下文正文。
export function cleanupItems(db) {
  return db
    .prepare(`SELECT id, identifier, title, version, status, workspace_id AS workspaceId,
    created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt,
    CASE WHEN EXISTS(SELECT 1 FROM work_item_workspace_owners o
      WHERE o.work_item_id=work_items.id AND o.workspace_id=work_items.workspace_id)
      THEN 'exclusive' ELSE 'legacy-shared' END AS workspaceBinding
    FROM work_items WHERE deleted_at IS NULL ${order}`)
    .all()
}

export function boardSummaries(db, prBranches) {
  // 仅在有待关联 PR 时随摘要读取分支，历史 Work 无需装配完整工作区。
  const branches = prBranches
    ? `(SELECT json_group_array(json_array(r.remote_url, COALESCE(NULLIF(wr.branch_name,''), w.branch_name)))
      FROM workspace_repositories wr JOIN repositories r ON r.id=wr.repository_id
      JOIN workspaces w ON w.id=wr.workspace_id WHERE wr.workspace_id=work_items.workspace_id)`
    : 'NULL'
  return db
    .prepare(`SELECT ${branches} AS branches, id, identifier, title, status, priority, group_name AS groupName,
    workspace_id AS workspaceId, version, sort_order AS sortOrder, updated_at AS updatedAt,
    CASE WHEN json_extract(workflow_stages_json, '$."$meta".workflowPreset') = 'release'
      THEN workflow_stages_json END AS releaseStages,
    json_extract(workflow_stages_json, '$."$meta".delivery.reviewStatus') AS reviewStatus,
    json_extract(workflow_stages_json, '$."$meta".delivery.prUrls') AS prUrls,
    json_extract(workflow_stages_json, '$."$meta".delivery.risks') AS risks
    FROM work_items WHERE deleted_at IS NULL ${order}`)
    .all()
    .map(({ branches, reviewStatus, prUrls, risks, releaseStages, ...row }) => {
      if (branches && branches !== '[]') {
        prBranches.set(row.id, JSON.parse(branches))
      }
      return {
        ...row,
        summaryOnly: true,
        ...(releaseStages && {
          workflowPreset: 'release',
          workflowStages: parseWorkflowState(releaseStages).workflowStages
        }),
        deliverySummary:
          reviewStatus || prUrls || risks
            ? {
                ...(reviewStatus && { reviewStatus }),
                ...(prUrls && { prUrls: JSON.parse(prUrls) }),
                ...(risks && { risks: JSON.parse(risks) })
              }
            : null
      }
    })
}

export function historySessions(db) {
  return db
    .prepare(`SELECT s.work_item_id AS workId, s.kind, s.session_id AS sessionId, s.worktree_id AS worktreeId
      FROM work_item_orca_sessions s JOIN work_items i ON i.id=s.work_item_id
      WHERE i.deleted_at IS NULL AND i.status IN ('done','canceled')`)
    .all()
}

export function batches(ids, read) {
  const result = []
  for (let start = 0; start < ids.length; start += 400) {
    const batch = ids.slice(start, start + 400)
    result.push(...read(batch.map(() => '?').join(','), batch))
  }
  return result
}

export function boardItems(store, ids) {
  const rows = ids
    ? batches(ids, (marks, batch) =>
        store.db
          .prepare(`SELECT * FROM work_items WHERE deleted_at IS NULL AND id IN (${marks})`)
          .all(...batch)
      )
    : store.db.prepare(`SELECT * FROM work_items WHERE deleted_at IS NULL ${order}`).all()
  const byId = new Map(rows.map((row) => [row.id, row]))
  return batches([...byId.keys()], (marks, batch) => assemble(store, marks, batch, byId))
}

export function assemble(store, marks, ids, rows) {
  const select = (sql) => store.db.prepare(sql).all(...ids)
  const grouped = (sql) => Map.groupBy(select(sql), (row) => row.work_item_id)
  const belongs = `work_item_id IN (${marks})`
  const threads = grouped(`SELECT work_item_id, thread_id FROM work_item_threads
    WHERE ${belongs} ORDER BY sort_order, thread_id`)
  const owners = grouped(`SELECT * FROM work_item_workspace_owners WHERE ${belongs}`)
  const executions = grouped(
    `SELECT work_item_id, binding_json FROM work_item_executions WHERE ${belongs}`
  )
  const contexts = grouped(
    `SELECT work_item_id, revision, state_json FROM work_context_current WHERE ${belongs}`
  )
  const sessions =
    grouped(`SELECT work_item_id, kind, session_id AS sessionId, worktree_id AS worktreeId,
    title, created_at AS createdAt FROM work_item_orca_sessions WHERE ${belongs} ORDER BY created_at DESC`)
  const coordinators = grouped(
    `SELECT work_item_id, session_key FROM work_item_orca_coordinators WHERE ${belongs}`
  )
  const todos =
    grouped(`SELECT work_item_id, COUNT(*) AS total, COUNT(*) - COUNT(completed_at) AS pending
    FROM work_item_todos WHERE ${belongs} GROUP BY work_item_id`)
  const dependencies = grouped(`WITH wanted(id) AS (VALUES ${ids.map(() => '(?)').join(',')}),
    edges AS (
      SELECT work_item_id, dependency_id AS target, 0 AS reverse FROM work_item_dependencies WHERE work_item_id IN wanted
      UNION ALL
      SELECT dependency_id, work_item_id, 1 FROM work_item_dependencies WHERE dependency_id IN wanted
    )
    SELECT e.*, i.identifier, i.title, i.status, i.deleted_at FROM edges e
    LEFT JOIN work_items i ON i.id=e.target ORDER BY e.target`)
  return ids.map((id) => {
    const row = rows.get(id)
    const binding = !row.workspace_id
      ? 'none'
      : owners.get(id)?.some((o) => o.workspace_id === row.workspace_id)
        ? 'exclusive'
        : 'legacy-shared'
    const saved = executions.get(id)?.[0].binding_json
    const parsed = saved ? JSON.parse(saved) : null
    const bindings = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
    const contextLayer = store.contexts.metadata(row, contexts.get(id)?.[0] ?? null)
    const sessionKey = coordinators.get(id)?.[0].session_key
    const counts = todos.get(id)?.[0]
    const edges = (reverse) =>
      (dependencies.get(id) ?? [])
        .filter((e) => e.reverse === reverse)
        .map((e) => ({
          id: e.target,
          identifier: e.identifier || e.target,
          title: e.title || '工作项已清理',
          status: e.status || null,
          unavailable: !e.identifier || Boolean(e.deleted_at)
        }))
    return {
      ...mapItem(
        row,
        (threads.get(id) ?? []).map((t) => t.thread_id),
        binding
      ),
      ...(sessionKey ? { orcaCoordinator: sessionKey } : {}),
      ...(sessions.has(id)
        ? { orcaSessions: sessions.get(id).map(({ work_item_id: _id, ...session }) => session) }
        : {}),
      todoCount: counts?.pending ?? 0,
      todoTotal: counts?.total ?? 0,
      contentFingerprint: contextLayer.fingerprint,
      contextLayer,
      blockedBy: edges(0),
      blocks: edges(1),
      execution: { bindings, binding: bindings.length === 1 ? bindings[0] : null }
    }
  })
}
