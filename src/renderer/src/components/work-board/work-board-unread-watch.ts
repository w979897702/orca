import { useAppStore } from '@/store'
import type { WorkUnreadRequest } from '../../../../shared/work-items/work-board-session'
import { hasWorkUnread, readWorkUnread } from './work-board-unread'

export function handleWorkUnread(request: WorkUnreadRequest): string[] {
  const state = useAppStore.getState()
  if (!state.persistedUIReady) {
    throw new Error('work_board_unread_not_ready')
  }
  if (request.kind === 'read') {
    readWorkUnread(request.item)
    return []
  }
  return request.items.filter((item) => hasWorkUnread(state, item)).map((item) => item.id)
}
