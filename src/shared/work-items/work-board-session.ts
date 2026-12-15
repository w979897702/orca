import type { MobileWorkBoardItem } from './mobile-work-board'

export type WorkWaitingPrompt = NonNullable<MobileWorkBoardItem['waitingPrompts']>[number]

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
