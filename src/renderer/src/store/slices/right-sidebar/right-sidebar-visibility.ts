import { displayedBoardWorkspace } from '@/lib/workspace/activation/work-board-host'
import type { AppState } from '@/store/types'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'

type ActiveView = AppState['activeView']
type WorkVisibility = Partial<
  Pick<
    AppState,
    'workDrawerOpen' | 'workDrawerSection' | 'workBoardHostedWorktreeId' | 'activeWorkspaceKey'
  >
>
export function codeVisible(
  state: WorkVisibility &
    Pick<AppState, 'activeView' | 'rightSidebarOpen'> &
    Partial<Pick<AppState, 'activeWorktreeId'>>
) {
  return state.activeView === 'work-board'
    ? state.workDrawerOpen && state.workDrawerSection === 'code' && !!displayedBoardWorkspace(state)
    : state.rightSidebarOpen
}

const RIGHT_SIDEBAR_SUPPRESSED_VIEWS = new Set<ActiveView>([
  'settings',
  'tasks',
  'activity',
  'automations',
  'space',
  'skills',
  'artifacts',
  'work-board',
  'mobile',
  'plugins'
])

export function canShowRightSidebarForView(activeView: ActiveView): boolean {
  return !RIGHT_SIDEBAR_SUPPRESSED_VIEWS.has(activeView)
}

/** Revealing a specific tab also needs the workspace layout, not the creation surface. */
export function canRevealRightSidebar(layout: {
  terminalWorkbenchVisible?: boolean
  activeView: ActiveView
  creationLayoutActive: boolean
}): boolean {
  return (
    !layout.creationLayoutActive &&
    (canShowRightSidebarForView(layout.activeView) ||
      (layout.activeView === 'work-board' && layout.terminalWorkbenchVisible === true))
  )
}

/** Workspace and creation surfaces have no titlebar strip, so the closed sidebar needs its own toggle there. */
export function showsFloatingRightSidebarToggle(layout: {
  activeView: ActiveView
  workspaceChromeActive: boolean
  creationLayoutActive: boolean
  rightSidebarOpen: boolean
}): boolean {
  return (
    (layout.workspaceChromeActive || layout.creationLayoutActive) &&
    !layout.rightSidebarOpen &&
    canShowRightSidebarForView(layout.activeView)
  )
}

/** Whether the open sidebar's shown tab can be read: creation publishes none, so only one published before it counts there. */
export function selectRightSidebarPanelsShown(
  state: Pick<AppState, 'rightSidebarOpen' | 'rightSidebarEffectiveTab'> &
    Parameters<typeof selectWorktreeCreationSurfaceShown>[0]
): boolean {
  return (
    !!codeVisible(state) &&
    !(selectWorktreeCreationSurfaceShown(state) && state.rightSidebarEffectiveTab === null)
  )
}

export function rightSidebarShowsPullRequestData(
  state: Pick<
    AppState,
    | 'activeView'
    | 'activeWorktreeId'
    | 'repos'
    | 'rightSidebarOpen'
    | 'rightSidebarTab'
    | 'worktreesByRepo'
  > &
    WorkVisibility
): boolean {
  if (
    (state.activeView !== 'work-board' && !canShowRightSidebarForView(state.activeView)) ||
    !codeVisible(state) ||
    (state.rightSidebarTab !== 'checks' && state.rightSidebarTab !== 'source-control')
  ) {
    return false
  }

  const activeWorktree = state.activeWorktreeId
    ? getIndexedWorktreeMap(selectWorktreesByRepo(state)).get(state.activeWorktreeId)
    : undefined
  const activeRepo = activeWorktree
    ? getIndexedRepoMap(state.repos).get(activeWorktree.repoId)
    : null
  const hasMultiRepoGitMembers =
    Boolean(activeWorktree?.taskFolderRoot) &&
    (activeWorktree?.taskFolderMembers?.some((member) => member.kind === 'git') ?? false)
  if (!activeRepo || (isFolderRepo(activeRepo) && !hasMultiRepoGitMembers)) {
    return false
  }

  return true
}
