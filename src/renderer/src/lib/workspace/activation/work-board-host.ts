import { getActiveSidebarWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import type { TopLevelView } from '../../../../../shared/ui-chrome/ui-chrome-types'

type WorkspaceHostState = {
  activeWorkspaceKey?: string | null
  activeWorktreeId?: string | null
  activeView?: TopLevelView
  workBoardHostedWorktreeId?: string | null
}

export function workBoardHostsWorkspace(state: WorkspaceHostState, worktreeId: string): boolean {
  return state.activeView === 'work-board' && state.workBoardHostedWorktreeId === worktreeId
}

export function displayedBoardWorkspace(state: WorkspaceHostState): string | null {
  const id = getActiveSidebarWorkspaceId(
    state.activeWorkspaceKey ?? null,
    state.activeWorktreeId ?? null
  )
  return id && workBoardHostsWorkspace(state, id) ? id : null
}

export function workspaceEngineVisible(
  view: TopLevelView,
  renderedId: string | null,
  displayed: string | null
) {
  return (
    view === 'terminal' || (view === 'work-board' && displayed !== null && renderedId === displayed)
  )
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
