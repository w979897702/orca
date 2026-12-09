export type WorkBoardTarget = { workId: string; repoId: string }
export type WorkBoardSession = {
  kind: 'chat' | 'terminal'
  sessionId: string
  worktreeId: string
  title: string
  updatedAt?: string
  dispatchId?: string
}
export type WorkUnreadTarget = {
  id: string
  workspaceBinding?: string
  orcaWorktreeIds?: string[]
  orcaSessions?: Pick<WorkBoardSession, 'kind' | 'sessionId' | 'worktreeId'>[]
}

export type WorkUnreadRequest =
  | { kind: 'watch'; items: WorkUnreadTarget[]; after?: string[] }
  | { kind: 'read'; item: WorkUnreadTarget }

export type WorkUnreadReply = { requestId: string } & ({ unreadIds: string[] } | { error: string })

export type WorkBoardReceipt = WorkBoardTarget & WorkBoardSession

export function workSessionKey(session: Pick<WorkBoardSession, 'kind' | 'sessionId'>) {
  return `orca:${session.kind}:${session.sessionId}`
}
