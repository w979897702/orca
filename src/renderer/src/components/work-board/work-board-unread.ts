import {
  SEAM_TAB_MAP_FIELDS,
  SEAM_SCOPED_TAB_RECORD_FIELDS
} from '@/store/workspace-layout/seam-record-fields'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { useEffect, useMemo } from 'react'
import { isOrcaWindowForegroundFocused } from '@/attention/orca-window-foreground-focus'
import { useOrcaWindowForegroundFocused } from '@/attention/use-orca-window-foreground-focused'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { isWorkspaceFlagSet } from '@/store/slices/workspace-attention/workspace-unread-flag-reads'
import {
  workspaceLiveMarkerKeysForHost,
  workspaceMarkerPaneKeysForHost
} from '@/store/slices/workspace-attention/workspace-marker-host'
import {
  completionPaneKeysByTabId,
  paneKeyTabId
} from '@/store/slices/workspace-attention/workspace-live-markers'
import { composeWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import type {
  WorkBoardSession,
  WorkUnreadTarget
} from '../../../../shared/work-items/work-board-session'
import type { Item } from './work-board-rpc'
import { workSessionTab } from './work-board-session'

const unreadKeys = [
  ...workspaceOwnerKeys,
  ...SEAM_TAB_MAP_FIELDS,
  'unreadTerminalTabs',
  'unreadAgentCompletionPanes',
  'manuallyUnreadTurnsByPaneKey',
  'floatingWorkspacePath',
  'workspacesMarkedUnreadByUser',
  SEAM_SCOPED_TAB_RECORD_FIELDS[0],
  SEAM_SCOPED_TAB_RECORD_FIELDS[1],
  'agentStatusByPaneKey',
  'agentStatusEpoch'
] as const
type UnreadState = Pick<AppState, (typeof unreadKeys)[number]>

function sameUnreadSources(a: UnreadState, b: UnreadState, exclusive: boolean) {
  return (
    a.unifiedTabsByWorktree === b.unifiedTabsByWorktree &&
    a.unreadTerminalTabs === b.unreadTerminalTabs &&
    a.unreadAgentCompletionPanes === b.unreadAgentCompletionPanes &&
    a.manuallyUnreadTurnsByPaneKey === b.manuallyUnreadTurnsByPaneKey &&
    (!exclusive ||
      (a.floatingWorkspacePath === b.floatingWorkspacePath &&
        a.tabsByWorktree === b.tabsByWorktree &&
        a.workspacesMarkedUnreadByUser === b.workspacesMarkedUnreadByUser &&
        a.terminalLayoutsByTabId === b.terminalLayoutsByTabId &&
        a.ptyIdsByTabId === b.ptyIdsByTabId &&
        a.agentStatusByPaneKey === b.agentStatusByPaneKey &&
        a.agentStatusEpoch === b.agentStatusEpoch &&
        workspaceOwnerKeys.every((key) => a[key] === b[key])))
  )
}

function createUnreadSelector(item: WorkUnreadTarget) {
  const exclusive = item.workspaceBinding === 'exclusive'
  let previous: UnreadState | undefined
  let unread = false
  return (state: UnreadState) => {
    if (!previous || !sameUnreadSources(previous, state, exclusive)) {
      unread = hasWorkUnread(state, item)
    }
    previous = state
    return unread
  }
}

export function useWorkUnread(item: WorkUnreadTarget, enabled = true) {
  const select = useMemo(
    () => (enabled ? createUnreadSelector(item) : () => false),
    [item, enabled]
  )
  return useAppStoreFields(unreadKeys, select)
}

const manualKeys = new WeakMap<AppState['manuallyUnreadTurnsByPaneKey'], string[]>()
function manualPaneKeys(state: UnreadState) {
  const turns = state.manuallyUnreadTurnsByPaneKey
  let keys = manualKeys.get(turns)
  if (!keys) {
    keys = Object.keys(turns)
    manualKeys.set(turns, keys)
  }
  return keys
}

function exclusiveWorktrees(item: WorkUnreadTarget) {
  return new Set(
    item.workspaceBinding === 'exclusive'
      ? [...(item.orcaWorktreeIds ?? []), ...(item.orcaSessions ?? []).map((s) => s.worktreeId)]
      : []
  )
}

function workspaceUnread(state: UnreadState, id: string) {
  return (
    state.workspacesMarkedUnreadByUser[composeWorktreeHostIdentity('local', id)] ||
    isWorkspaceFlagSet(state, id, 'local') ||
    !workspaceLiveMarkerKeysForHost(state, id, 'local').next().done ||
    workspaceMarkerPaneKeysForHost(state, id, 'local', manualPaneKeys(state)).size > 0
  )
}

function sessionMarkers(
  state: UnreadState,
  session: Pick<WorkBoardSession, 'kind' | 'sessionId' | 'worktreeId'>
) {
  const { sessionId, worktreeId, kind } = session
  const chat = kind === 'chat'
  const tab = workSessionTab(state, session)
  const tabIds = new Set([sessionId, ...(tab ? [tab.id] : [])])
  const keys = chat
    ? [chatPaneKey(sessionId), sessionId]
    : [
        sessionId,
        ...(completionPaneKeysByTabId(state.unreadAgentCompletionPanes).get(sessionId) ?? []),
        ...manualPaneKeys(state).filter((key) => paneKeyTabId(key) === sessionId)
      ]
  return {
    panes: keys.filter(
      (key) =>
        state.unreadAgentCompletionPanes[key] ||
        state.manuallyUnreadTurnsByPaneKey[key] !== undefined
    ),
    tabs: [...tabIds]
      .filter((id) => state.unreadTerminalTabs[id])
      .map((tabId) => ({
        tabId,
        worktreeId,
        ...(chat ? { sessionId } : {})
      }))
  }
}

export function hasWorkUnread(state: UnreadState, item: WorkUnreadTarget) {
  return (
    (item.orcaSessions ?? []).some((session) => {
      const { panes, tabs } = sessionMarkers(state, session)
      return panes.length > 0 || tabs.length > 0
    }) || [...exclusiveWorktrees(item)].some((id) => workspaceUnread(state, id))
  )
}

export function readWorkUnread(item: WorkUnreadTarget) {
  const state = useAppStore.getState()
  const markers = (item.orcaSessions ?? []).map((s) => sessionMarkers(state, s))
  const panes = markers.flatMap((m) => m.panes)
  const targets = markers.flatMap((m) => m.tabs)
  if (panes.length) {
    state.acknowledgeAgents(panes)
  }
  if (panes.length || targets.length) {
    state.readOnScreenAttention(
      {
        workspaceIds: [...new Set((item.orcaSessions ?? []).map((s) => s.worktreeId))],
        targets
      },
      { screenArrived: false, markersRead: true }
    )
  }
  for (const id of exclusiveWorktrees(item)) {
    const current = useAppStore.getState()
    const manual = workspaceMarkerPaneKeysForHost(current, id, 'local', manualPaneKeys(current))
    if (manual.size) {
      state.acknowledgeAgents([...manual])
    }
    if (workspaceUnread(useAppStore.getState(), id)) {
      state.setWorkspaceUnreadByUser(id, false, 'local')
    }
  }
}

export function useReadWorkUnread(item: Item, session?: WorkBoardSession) {
  const focused = useOrcaWindowForegroundFocused(true)
  const unread = useWorkUnread(item, focused)
  useEffect(() => {
    if (!unread || !isOrcaWindowForegroundFocused()) {
      return
    }
    readWorkUnread(item)
  }, [item, session, focused, unread])
}

export function markAllWorkRead(items: Item[]) {
  for (const row of items) {
    if (hasWorkUnread(useAppStore.getState(), row)) {
      readWorkUnread(row)
    }
  }
}
