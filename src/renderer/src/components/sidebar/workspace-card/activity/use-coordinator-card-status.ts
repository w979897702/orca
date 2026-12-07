import { useAppStore } from '@/store'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { selectCoordinatorCardUnread } from './coordinator-card-unread'

export function useCoordinatorCardUnread(worktree: Worktree) {
  return useAppStore((state) => selectCoordinatorCardUnread(state, worktree))
}
