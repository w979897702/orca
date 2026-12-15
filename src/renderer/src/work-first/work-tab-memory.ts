import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { useAppStore } from '@/store'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import { worktreeGitCopyHostId } from '@/lib/workspace/ownership/worktree-git-copy'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'

export type WorkLocation = {
  workId: string
  worktreeId: string
  host: ExecutionHostId | null
  groupId?: string
  tabId?: string
}
export function locateWork(workId: string, worktreeId: string): WorkLocation {
  return { workId, worktreeId, host: worktreeGitCopyHostId(useAppStore.getState(), worktreeId) }
}
const lastTree = new Map<string, WorkLocation>()
export function lastWorkspace(primary: WorkLocation, allowed: ReadonlySet<string>) {
  const saved = lastTree.get(key(primary))
  return saved && allowed.has(saved.worktreeId) && rememberedTab(saved) ? saved : primary
}
export function rememberWorkspace(primary: WorkLocation, location: WorkLocation) {
  lastTree.delete(key(primary))
  if (location.worktreeId !== primary.worktreeId) {
    lastTree.set(key(primary), {
      workId: location.workId,
      host: location.host,
      worktreeId: location.worktreeId
    })
    if (lastTree.size > 256) {
      lastTree.delete(lastTree.keys().next().value!)
    }
  }
}
const memory = new Map<string, WorkLocation>()
function key({ workId, host, worktreeId }: WorkLocation) {
  return JSON.stringify([workId, host, worktreeId])
}
export function tabBelongsTo(tab: Tab, location: WorkLocation) {
  const host =
    tab.contentType === 'agent-session'
      ? structuredAgentSessionOwnerForTab(useAppStore.getState(), tab)
      : (tab.executionHostId ?? worktreeGitCopyHostId(useAppStore.getState(), tab.worktreeId))
  return tab.worktreeId === location.worktreeId && !!host && location.host === host
}
export function rememberTab(location: WorkLocation) {
  const tab = selectActiveTabForWorktree(useAppStore.getState(), location.worktreeId)
  const id = key(location)
  memory.delete(id)
  if (tab && tabBelongsTo(tab, location)) {
    memory.set(id, { ...location, groupId: tab.groupId, tabId: tab.id })
    if (memory.size > 256) {
      memory.delete(memory.keys().next().value!)
    }
  }
}
export function rememberedTab(location: WorkLocation) {
  const saved = location.tabId ? location : memory.get(key(location))
  return (
    saved &&
    useAppStore
      .getState()
      .unifiedTabsByWorktree[location.worktreeId]?.find(
        (tab) => tab.id === saved.tabId && tabBelongsTo(tab, location)
      )
  )
}
