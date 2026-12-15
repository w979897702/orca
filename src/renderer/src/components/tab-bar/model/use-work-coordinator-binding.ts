import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import {
  knownWorktreeKeys,
  selectKnownWorktreeById
} from '@/store/workspaces/selection/known-worktree-selection'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { getWorkCoordinatorBinding } from './work-coordinator-binding'

export function useWorkCoordinatorBinding(worktreeId: string, host?: ExecutionHostId) {
  return useAppStoreFields(
    knownWorktreeKeys,
    useShallow((state) =>
      getWorkCoordinatorBinding(selectKnownWorktreeById(state, worktreeId, host))
    )
  )
}
