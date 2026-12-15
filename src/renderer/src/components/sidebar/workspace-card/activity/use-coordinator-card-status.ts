import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { coordinatorUnreadKeys, selectCoordinatorCardUnread } from './coordinator-card-unread'

export function useCoordinatorCardUnread(worktree: Worktree) {
  return useAppStoreFields(coordinatorUnreadKeys, (state) =>
    selectCoordinatorCardUnread(state, worktree)
  )
}
