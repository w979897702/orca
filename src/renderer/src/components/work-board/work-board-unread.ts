import { useEffect } from 'react'
import { isOrcaWindowForegroundFocused } from '@/attention/orca-window-foreground-focus'
import { useOrcaWindowForegroundFocused } from '@/attention/use-orca-window-foreground-focused'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { isWorkspaceFlagSet } from '@/store/slices/workspace-attention/workspace-unread-flag-reads'
import {
  workspaceHasLiveMarkerForHost,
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

function exclusiveWorktrees(item: WorkUnreadTarget) {
  return new Set(
    item.workspaceBinding === 'exclusive'
      ? [...(item.orcaWorktreeIds ?? []), ...(item.orcaSessions ?? []).map((s) => s.worktreeId)]
      : []
  )
}

function workspaceUnread(state: AppState, id: string) {
  return (
    state.workspacesMarkedUnreadByUser[composeWorktreeHostIdentity('local', id)] ||
    isWorkspaceFlagSet(state, id, 'local') ||
    workspaceHasLiveMarkerForHost(state, id, 'local') ||
    workspaceMarkerPaneKeysForHost(
      state,
      id,
      'local',
      Object.keys(state.manuallyUnreadTurnsByPaneKey)
    ).size > 0
  )
}

function sessionMarkers(
  state: AppState,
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
        ...Object.keys(state.manuallyUnreadTurnsByPaneKey).filter(
          (key) => paneKeyTabId(key) === sessionId
        )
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

export function hasWorkUnread(state: AppState, item: WorkUnreadTarget) {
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
    const manual = workspaceMarkerPaneKeysForHost(
      current,
      id,
      'local',
      Object.keys(current.manuallyUnreadTurnsByPaneKey)
    )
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
  const unread = useAppStore((state) => focused && hasWorkUnread(state, item))
  useEffect(() => {
    if (!unread || !isOrcaWindowForegroundFocused()) {
      return
    }
    readWorkUnread(item)
  }, [item, session, focused, unread])
}
