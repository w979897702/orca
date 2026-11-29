import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'

export type CoordinatorBinding = { key: string; host: NonNullable<Tab['executionHostId']> }
const bindings = new Map<string, Set<CoordinatorBinding>>()

export function registerCoordinator(worktreeId: string, binding: CoordinatorBinding): () => void {
  const entries = bindings.get(worktreeId) ?? new Set<CoordinatorBinding>()
  entries.add(binding)
  bindings.set(worktreeId, entries)
  return () => {
    entries.delete(binding)
    if (!entries.size) {
      bindings.delete(worktreeId)
    }
  }
}

export function isCoordinatorTab(tab: Tab, binding: CoordinatorBinding): boolean {
  if (tab.executionHostId && tab.executionHostId !== binding.host) {
    return false
  }
  if (tab.contentType !== 'terminal' && tab.contentType !== 'agent-session') {
    return false
  }
  const kind = tab.contentType === 'terminal' ? 'terminal' : 'chat'
  return (
    binding.key === `orca:${kind}:${tab.entityId}` ||
    binding.key === tab.entityId ||
    binding.key === tab.aiVaultTitle?.sessionId
  )
}

export function currentCoordinatorTab(tab: Tab): boolean {
  const entries = bindings.get(tab.worktreeId)
  return !!entries && Array.from(entries).some((binding) => isCoordinatorTab(tab, binding))
}
