import { useAppStore } from '@/store'
import { workBoardHostsWorkspace } from './work-board-host'
import { activateAndRevealWorkspace } from './worktree-activation'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

export function revealLinkedFileWorkspace(
  worktreeId: string | null,
  executionHostId: ExecutionHostId
) {
  if (worktreeId && !workBoardHostsWorkspace(useAppStore.getState(), worktreeId)) {
    activateAndRevealWorkspace(worktreeId, { providesInitialSurface: true, executionHostId })
  }
}
