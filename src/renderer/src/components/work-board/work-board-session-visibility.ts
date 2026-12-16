import {
  workSessionKey,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'

const keepVisible = new Set([
  'working',
  'monitoring',
  'waiting',
  'permission',
  'failed',
  'blocked',
  'interrupted',
  'unverifiable'
])
const recentWindow = 30 * 60 * 1000
const completedWorkerWindow = 2 * 60 * 1000

export type SessionActivity = {
  status: string
  workerState?: string
  updatedAt: number
  runningSince?: number
}

export function sessionIsRunning(entry?: SessionActivity) {
  return (
    entry?.status === 'working' ||
    entry?.status === 'monitoring' ||
    entry?.workerState === 'working'
  )
}

export function partitionWorkSessions(
  sessions: readonly WorkBoardSession[],
  coordinator: string | undefined,
  selected: string,
  activity: ReadonlyMap<string, SessionActivity>,
  now: number,
  dismissed: Readonly<Record<string, number>> = {}
) {
  const visibleSessions: WorkBoardSession[] = []
  const hiddenSessions: { session: WorkBoardSession; updatedAt: number }[] = []
  let hasExpiringSession = false
  for (const session of sessions) {
    const key = workSessionKey(session)
    const live = activity.get(key)
    const updatedAt = Math.max(Date.parse(session.updatedAt ?? '') || 0, live?.updatedAt ?? 0)
    const windowMs = live?.workerState === 'completed' ? completedWorkerWindow : recentWindow
    if (key === coordinator) {
      visibleSessions.unshift(session)
    } else if (key in dismissed) {
      hiddenSessions.push({ session, updatedAt })
    } else if (
      key === selected ||
      session.running ||
      session.waiting ||
      (live && (keepVisible.has(live.status) || keepVisible.has(live.workerState ?? '')))
    ) {
      visibleSessions.push(session)
    } else if (updatedAt && updatedAt >= now - windowMs) {
      visibleSessions.push(session)
      hasExpiringSession = true
    } else {
      hiddenSessions.push({ session, updatedAt })
    }
  }
  hiddenSessions.sort((a, b) => b.updatedAt - a.updatedAt)
  return { visibleSessions, hiddenSessions, hasExpiringSession }
}
