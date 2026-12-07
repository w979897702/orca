import { matchesWorkCoordinator } from '../../../../../shared/work-items/work-coordinator-key'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { AppState } from '@/store/types'

export type CoordinatorBinding = { key: string; host: NonNullable<Tab['executionHostId']> }

export function getWorkCoordinatorBinding(
  worktree?: Pick<Worktree, 'coordinatorKey' | 'hostId'> | null
): CoordinatorBinding | null {
  return worktree?.coordinatorKey
    ? { key: worktree.coordinatorKey, host: worktree.hostId ?? 'local' }
    : null
}

export function isCoordinatorTab(tab: Tab, binding: CoordinatorBinding): boolean {
  if (tab.executionHostId && tab.executionHostId !== binding.host) {
    return false
  }
  if (tab.contentType !== 'terminal' && tab.contentType !== 'agent-session') {
    return false
  }
  const kind = tab.contentType === 'terminal' ? 'terminal' : 'chat'
  return matchesWorkCoordinator(binding.key, kind, tab.entityId, tab.aiVaultTitle?.sessionId)
}

export function selectCoordinatorTab(
  state: Pick<AppState, 'unifiedTabsByWorktree'>,
  worktreeId: string,
  binding: CoordinatorBinding
): Tab | undefined {
  return state.unifiedTabsByWorktree[worktreeId]?.find((tab) => isCoordinatorTab(tab, binding))
}
