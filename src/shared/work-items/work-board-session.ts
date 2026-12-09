export type WorkBoardTarget = { workId: string; repoId: string }
export type WorkBoardSession = {
  kind: 'chat' | 'terminal'
  sessionId: string
  worktreeId: string
  title: string
  updatedAt?: string
  dispatchId?: string
}
export type WorkBoardReceipt = WorkBoardTarget & WorkBoardSession

export function workSessionKey(session: Pick<WorkBoardSession, 'kind' | 'sessionId'>) {
  return `orca:${session.kind}:${session.sessionId}`
}
