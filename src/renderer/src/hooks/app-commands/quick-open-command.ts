import { focusedWorkBoardWorkspace } from '@/lib/workspace/activation/work-board-host'
import type { AppState } from '../../store/types'

export function toggleQuickOpenFromShortcut(
  state: Pick<
    AppState,
    'activeModal' | 'activeView' | 'activeWorktreeId' | 'openModal' | 'closeModal'
  >
): void {
  if (state.activeModal === 'quick-open') {
    state.closeModal()
    return
  }
  if (
    (state.activeView === 'terminal' && state.activeWorktreeId !== null) ||
    focusedWorkBoardWorkspace(state)
  ) {
    state.openModal('quick-open')
  }
}
