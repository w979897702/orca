import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { getWorkCoordinatorBinding } from './work-coordinator-binding'

export function useWorkCoordinatorBinding(worktreeId: string, host?: ExecutionHostId) {
  return useAppStore(
    useShallow((state) =>
      getWorkCoordinatorBinding(selectKnownWorktreeById(state, worktreeId, host))
    )
  )
}
