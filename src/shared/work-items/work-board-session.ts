import type { MobileWorkBoardItem } from './mobile-work-board'

export type WorkWaitingPrompt = NonNullable<MobileWorkBoardItem['waitingPrompts']>[number]

type HistoryItem = Pick<MobileWorkBoardItem, 'id' | 'historySortAt' | 'updatedAt' | 'createdAt'>

// 时间均为 UTC ISO 字符串，按二进制顺序比较，与 SQLite 使用相同的平局规则。
function descending(a = '', b = '') {
  return a === b ? 0 : a > b ? -1 : 1
}

export function byRecentWorkActivity(a: HistoryItem, b: HistoryItem) {
  if (!a.updatedAt || !b.updatedAt) {
    return 0
  }
  return (
    descending(a.historySortAt ?? a.updatedAt, b.historySortAt ?? b.updatedAt) ||
    descending(a.updatedAt, b.updatedAt) ||
    // 轻摘要省略创建时间，同更新时间保留 SQL 按创建时间和 ID 排好的顺序。
    (a.createdAt && b.createdAt
      ? descending(a.createdAt, b.createdAt) || descending(a.id, b.id)
      : 0)
  )
}

export function compareWaitingPrompts(a: WorkWaitingPrompt, b: WorkWaitingPrompt) {
  return (
    Number(b.state === 'blocked') - Number(a.state === 'blocked') ||
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
  )
}

export function workWaitingRows<
  T extends Pick<MobileWorkBoardItem, 'id' | 'status' | 'waitingPrompts'>
>(items: readonly T[], pins: readonly string[]) {
  const seen = new Set<string>()
  return items
    .flatMap((item) =>
      item.status === 'done' || item.status === 'canceled'
        ? []
        : (item.waitingPrompts ?? []).map((prompt) => ({
            item,
            prompt,
            pinned: pins.includes(item.id)
          }))
    )
    .sort((a, b) => compareWaitingPrompts(a.prompt, b.prompt))
    .filter(({ prompt }) => {
      if (seen.has(prompt.paneKey)) {
        return false
      }
      seen.add(prompt.paneKey)
      return true
    })
}

export type WorkBoardTarget = { workId: string; repoId: string }
export type WorkBoardSession = {
  kind: 'chat' | 'terminal'
  sessionId: string
  worktreeId: string
  title: string
  createdAt?: string
  updatedAt?: string
  agent?: string
  running?: boolean
  waiting?: boolean
  dispatchId?: string
}
export type WorkUnreadTarget = {
  id: string
  workspaceBinding?: string
  orcaWorktreeIds?: string[]
  orcaSessions?: Pick<WorkBoardSession, 'kind' | 'sessionId' | 'worktreeId'>[]
}

export type WorkUnreadRequest =
  | { kind: 'watch'; items: WorkUnreadTarget[] }
  | { kind: 'read'; item: WorkUnreadTarget }

export type WorkUnreadReply = { requestId: string } & ({ unreadIds: string[] } | { error: string })

export type WorkBoardReceipt = WorkBoardTarget & WorkBoardSession

export function workSessionKey(session: Pick<WorkBoardSession, 'kind' | 'sessionId'>) {
  return `orca:${session.kind}:${session.sessionId}`
}

function sessionActivity(session: WorkBoardSession) {
  const updated = Date.parse(session.updatedAt ?? '')
  const created = Date.parse(session.createdAt ?? '')
  return Number.isFinite(updated)
    ? updated
    : Number.isFinite(created)
      ? created
      : Number.MIN_SAFE_INTEGER
}

export function byRecentSessionActivity(a: WorkBoardSession, b: WorkBoardSession) {
  return sessionActivity(b) - sessionActivity(a)
}
