import { codeVisible } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { displayedBoardWorkspace } from '@/lib/workspace/activation/work-board-host'

export function useDisplayedWorkspace() {
  return useAppStoreFields(
    ['activeView', 'workBoardHostedWorktreeId', 'activeWorktreeId', 'activeWorkspaceKey'],
    displayedBoardWorkspace
  )
}

export function useCodePanelOpen() {
  return useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'workBoardHostedWorktreeId',
      'workDrawerOpen',
      'workDrawerSection',
      'rightSidebarOpen'
    ],
    (s) => !!codeVisible(s)
  )
}
