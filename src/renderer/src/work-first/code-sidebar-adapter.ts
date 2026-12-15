import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { displayedBoardWorkspace } from '@/lib/workspace/activation/work-board-host'

export function openChanges(id: string) {
  if (displayedBoardWorkspace(useAppStore.getState()) !== id) {
    return
  }
  useAppStore.setState({ workDrawerSection: 'code', workDrawerOpen: true })
  if (id.startsWith('folder:')) {
    appStoreActions.showRightSidebarFiles()
  } else {
    appStoreActions.setRightSidebarTab('source-control')
  }
}

export function interceptWorkNavigation(id: string, host?: string) {
  const state = useAppStore.getState()
  if (state.activeView !== 'work-board') {
    return false
  }
  if (displayedBoardWorkspace(state) !== id || host !== state.activeWorkspaceExecutionHostId) {
    toast.info(
      translate('workFirst.other', 'Switch to native Orca view to open another workspace.')
    )
  }
  return true
}
