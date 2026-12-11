import type { TopLevelView } from '../../../../../shared/ui-chrome/ui-chrome-types'

type WorkspaceHostState = {
  activeView?: TopLevelView
  workBoardHostedWorktreeId?: string | null
}

export function workBoardHostsWorkspace(state: WorkspaceHostState, worktreeId: string): boolean {
  return state.activeView === 'work-board' && state.workBoardHostedWorktreeId === worktreeId
}

export function focusedWorkBoardWorkspace(state: WorkspaceHostState): string | null {
  if (state.activeView !== 'work-board' || !state.workBoardHostedWorktreeId) {
    return null
  }
  const host = document.activeElement?.closest<HTMLElement>('[data-work-board-workspace]')
  return host?.dataset.workBoardWorkspace === state.workBoardHostedWorktreeId
    ? state.workBoardHostedWorktreeId
    : null
}
