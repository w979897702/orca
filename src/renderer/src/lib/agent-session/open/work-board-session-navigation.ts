import type { WorkBoardSession } from '../../../../../shared/work-items/work-board-session'

export type SessionTarget = Pick<WorkBoardSession, 'kind' | 'worktreeId' | 'sessionId'>
type Navigate = (target: SessionTarget) => boolean
let navigate: Navigate | undefined

export function registerWorkBoardNavigation(handler: Navigate) {
  navigate = handler
  return () => {
    if (navigate === handler) {
      navigate = undefined
    }
  }
}

export function workBoardNavigation() {
  return navigate
}
