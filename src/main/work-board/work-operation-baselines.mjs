import { rowPreset } from './work-item-row.mjs'
import { parseWorkflowState } from '../../shared/work-items/workflow-delivery.ts'
import { createHash } from 'node:crypto'

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fail = (message, code = 'BASELINE_INVALID', details) => {
  throw Object.assign(new Error(message), { code, details })
}
const parse = (row) => (row ? JSON.parse(row.value) : null)

// 基线只保存读取事实，不能代替当前业务门禁。
export class WorkOperationBaselines {
  constructor(db) {
    this.db = db
    db.exec(`CREATE TABLE IF NOT EXISTS work_operation_baselines (
      work_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE, token TEXT NOT NULL,
      value TEXT NOT NULL, PRIMARY KEY(work_id, token));`)
  }
  snapshot(row) {
    const dependencies = this.db
      .prepare(
        'SELECT dependency_id FROM work_item_dependencies WHERE work_item_id = ? ORDER BY dependency_id'
      )
      .all(row.id)
      .map((entry) => entry.dependency_id)
    const hasWorkspaces = this.db
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'workspaces'")
      .get()
    const workspace =
      row.workspace_id && hasWorkspaces
        ? this.db
            .prepare('SELECT id, workspace_path, status, archived_at FROM workspaces WHERE id = ?')
            .get(row.workspace_id)
        : null
    const repositories = workspace
      ? this.db
          .prepare(
            'SELECT repository_id, base_branch, worktree_path, base_commit, status FROM workspace_repositories WHERE workspace_id = ? ORDER BY repository_id'
          )
          .all(row.workspace_id)
      : []
    const threadIds = this.db
      .prepare('SELECT thread_id FROM work_item_threads WHERE work_item_id = ? ORDER BY thread_id')
      .all(row.id)
      .map((entry) => entry.thread_id)
    return {
      workspace: { workspace: workspace || null, repositories },
      threadIds,
      title: row.title,
      description: row.description,
      workspaceId: row.workspace_id,
      status: ['in_progress', 'in_review'].includes(row.status) ? 'active' : row.status,
      priority: row.priority,
      assignee: row.assignee,
      workflowPreset: rowPreset(row),
      deliveryScope: parseWorkflowState(row.workflow_stages_json).deliveryScope,
      crossReviewMode: row.cross_review_mode,
      groupName: row.group_name,
      blockedByIds: dependencies
    }
  }
  baseline(row, contexts) {
    const value = this.snapshot(row, contexts),
      token = hash(value)
    this.db
      .prepare('INSERT OR IGNORE INTO work_operation_baselines VALUES (?, ?, ?)')
      .run(row.id, token, JSON.stringify(value))
    return token
  }
  afterWrite(row, contexts, token, fields) {
    const old = parse(
      this.db
        .prepare('SELECT value FROM work_operation_baselines WHERE work_id = ? AND token = ?')
        .get(row.id, token)
    )
    if (!old) {
      fail('原已读基线不存在', 'BASELINE_REQUIRED')
    }
    const current = this.snapshot(row, contexts)
    const value = Object.fromEntries(
      Object.keys(current).map((key) => [key, fields.includes(key) ? current[key] : old[key]])
    )
    const next = hash(value)
    this.db
      .prepare('INSERT OR IGNORE INTO work_operation_baselines VALUES (?, ?, ?)')
      .run(row.id, next, JSON.stringify(value))
    return next
  }
  check(row, contexts, token, fields) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      fail('缺少有效的已读基线，请读取 context get', 'BASELINE_REQUIRED')
    }
    const old = parse(
      this.db
        .prepare('SELECT value FROM work_operation_baselines WHERE work_id = ? AND token = ?')
        .get(row.id, token)
    )
    if (!old) {
      fail('已读基线不存在，请完整读取 context get', 'BASELINE_REQUIRED')
    }
    const current = this.snapshot(row, contexts)
    const changedFields = fields.filter(
      (key) => JSON.stringify(old[key]) !== JSON.stringify(current[key])
    )
    if (changedFields.length) {
      const changes = Object.fromEntries(changedFields.map((key) => [key, current[key]]))
      const complete = JSON.stringify(changes).length <= 8000
      fail('操作相关内容已变化；处理变化后再提交', 'RELATED_CHANGE', {
        changedFields,
        ...(complete ? { changes, baseline: this.baseline(row, contexts) } : {}),
        complete,
        read: { command: 'context get', id: row.identifier },
        version: row.version
      })
    }
  }
}
