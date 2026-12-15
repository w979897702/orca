import { join } from 'node:path'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import Database from '../sqlite/sync-database'
import type { StructuredAgentSessionHostDeps } from '../native-chat/agent-session-wire/host/structured-agent-session-host-types'

export type ArchivedTarget = { workspaces: string[]; tree: string }
type Wait = ArchivedTarget & { resume: () => void }
const parked = new Set<Wait>()

export function onArchiveRecovery(target: ArchivedTarget, resume: () => void) {
  const wait = { ...target, resume }
  parked.add(wait)
  return () => parked.delete(wait)
}

export function retryArchivedSessions(change: { workspace: string } | { repo?: string }) {
  for (const wait of parked) {
    if (
      'workspace' in change
        ? !wait.workspaces.includes(change.workspace)
        : change.repo &&
          !wait.tree.startsWith(`${change.repo}::`) &&
          !wait.tree.startsWith('folder:')
    ) {
      continue
    }
    parked.delete(wait)
    wait.resume()
  }
}

// 仅在本机目录已能回答查询且精确选择器缺失时读取 Work 归属。未打开过任务中心时不能创建数据库。
export async function archivedSessionTarget(
  deps: Pick<StructuredAgentSessionHostDeps, 'store' | 'resolveWorkspacePath'>,
  sessionId: string
): Promise<ArchivedTarget | null> {
  const record = deps.store.getRecord(sessionId)
  if (!record || record.launchDirectory !== undefined || !deps.resolveWorkspacePath) {
    return null
  }
  const { executionHostId, wslDistro, workspaceId: tree } = record.location
  if (executionHostId !== 'local' || wslDistro !== null) {
    return null
  }
  try {
    await deps.resolveWorkspacePath(tree)
    return null
  } catch (error) {
    if (!(error instanceof Error && error.message === 'selector_not_found')) {
      return null
    }
  }
  const current = deps.store.getRecord(sessionId)
  if (
    !current ||
    current.launchDirectory !== undefined ||
    current.location.workspaceId !== tree ||
    current.location.executionHostId !== executionHostId ||
    current.location.wslDistro !== null
  ) {
    return null
  }
  try {
    const filename =
      process.env.ORCA_WORK_BOARD_DATABASE_PATH ||
      join(getCanonicalUserDataPath(), 'work-board', 'control-center.db')
    const db = new Database(filename, { readonly: true, fileMustExist: true, timeout: 0 })
    try {
      const rows = db
        .prepare(`SELECT s.worktree_id, w.id, w.archived_at
        FROM work_item_orca_sessions s JOIN work_items i ON i.id=s.work_item_id
        LEFT JOIN workspaces w ON w.id=i.workspace_id
        WHERE s.kind='chat' AND s.session_id=? AND i.deleted_at IS NULL`)
        .all(sessionId)
      if (!rows.length || rows.some((r) => r.worktree_id !== tree || !r.archived_at || !r.id)) {
        return null
      }
      return { tree, workspaces: rows.map((r) => String(r.id)) }
    } finally {
      db.close()
    }
  } catch {
    // 数据库不存在、繁忙或尚未初始化时，沿用正常的瞬时失败重试。
    return null
  }
}
