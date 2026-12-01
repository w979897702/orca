import { useAppStore } from '@/store'
import { useWorkCoordinatorBinding } from '@/components/tab-bar/model/use-work-coordinator-binding'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { selectCoordinatorCardUnread } from './coordinator-card-unread'

export function useCoordinatorCardUnread(worktree: Worktree) {
  useWorkCoordinatorBinding(worktree.id)
  return useAppStore((state) => selectCoordinatorCardUnread(state, worktree))
}
