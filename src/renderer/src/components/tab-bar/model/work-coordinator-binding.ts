import { isConfirmedFileNotFoundError } from '../../../../../shared/file-write/file-write-disk-precondition'
import { matchesWorkCoordinator } from '../../../../../shared/work-items/work-coordinator-key'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AppState } from '@/store/types'

export type CoordinatorBinding = { key: string; host: NonNullable<Tab['executionHostId']> }
type Entry = { path?: string; binding: CoordinatorBinding | null; pending?: Promise<void> }
const bindings = new Map<string, Map<CoordinatorBinding['host'], Entry>>()
const listeners = new Map<string, Set<() => void>>()
const maxCachedWorktrees = 512

function notify(worktreeId: string) {
  listeners.get(worktreeId)?.forEach((listener) => listener())
}

export function subscribeWorkCoordinatorBinding(worktreeId: string, listener: () => void) {
  const group = listeners.get(worktreeId) ?? new Set()
  group.add(listener)
  listeners.set(worktreeId, group)
  return () => {
    group.delete(listener)
    if (!group.size) {
      listeners.delete(worktreeId)
    }
  }
}

function setEntry(worktreeId: string, host: CoordinatorBinding['host'], entry: Entry) {
  const group = bindings.get(worktreeId) ?? new Map()
  group.set(host, entry)
  bindings.delete(worktreeId)
  bindings.set(worktreeId, group)
}

function removeEntry(worktreeId: string, host: CoordinatorBinding['host']) {
  const group = bindings.get(worktreeId)
  group?.delete(host)
  if (!group?.size) {
    bindings.delete(worktreeId)
  }
}

export function getWorkCoordinatorBinding(
  worktreeId: string,
  host?: Tab['executionHostId'],
  path?: string
): CoordinatorBinding | null {
  const group = bindings.get(worktreeId)
  if (host) {
    const entry = group?.get(host)
    return !path || path === entry?.path ? (entry?.binding ?? null) : null
  }
  for (const entry of group?.values() ?? []) {
    if (entry.binding) {
      return entry.binding
    }
  }
  return null
}

export function refreshWorkCoordinatorBinding(
  worktreeId: string,
  host: CoordinatorBinding['host'],
  path: string,
  readKey: () => Promise<string | null>
): Promise<void> {
  const previous = bindings.get(worktreeId)?.get(host)
  if (previous?.path === path && previous.pending) {
    return previous.pending
  }
  const entry: Entry = previous?.path === path ? previous : { path, binding: null }
  setEntry(worktreeId, host, entry)
  entry.pending = Promise.resolve()
    .then(readKey)
    .catch((error: unknown) => {
      return isConfirmedFileNotFoundError(error) ? null : (entry.binding?.key ?? null)
    })
    .then((key) => {
      if (bindings.get(worktreeId)?.get(host) !== entry) {
        return
      }
      entry.pending = undefined
      const changed = key !== (entry.binding?.key ?? null)
      if (!key) {
        removeEntry(worktreeId, host)
      }
      if (changed) {
        entry.binding = key ? { host, key } : null
        notify(worktreeId)
      }
      for (const [id, group] of bindings) {
        if (bindings.size <= maxCachedWorktrees) {
          break
        }
        if (!listeners.has(id) && !Array.from(group.values()).some((item) => item.pending)) {
          bindings.delete(id)
        }
      }
    })
  if (entry !== previous && previous?.binding) {
    notify(worktreeId)
  }
  return entry.pending
}

export function registerCoordinator(worktreeId: string, binding: CoordinatorBinding): () => void {
  const entry = { binding }
  setEntry(worktreeId, binding.host, entry)
  notify(worktreeId)
  return () => {
    if (bindings.get(worktreeId)?.get(binding.host) === entry) {
      removeEntry(worktreeId, binding.host)
      notify(worktreeId)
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
  return matchesWorkCoordinator(binding.key, kind, tab.entityId, tab.aiVaultTitle?.sessionId)
}

export function currentCoordinatorTab(tab: Tab): boolean {
  const entries = bindings.get(tab.worktreeId)
  return (
    !!entries &&
    Array.from(entries.values()).some(({ binding }) => binding && isCoordinatorTab(tab, binding))
  )
}

export function selectCoordinatorTab(
  state: Pick<AppState, 'unifiedTabsByWorktree'>,
  worktreeId: string,
  binding: CoordinatorBinding
): Tab | undefined {
  return state.unifiedTabsByWorktree[worktreeId]?.find((tab) => isCoordinatorTab(tab, binding))
}
