import type { AppState } from '@/store/types'
import type { NotificationDispatchRequest } from '../../../shared/notifications/notification-settings-types'
import type { TerminalTab } from '../../../shared/workspace-layout/terminal-tab-types'
import { mainAgentState } from '../../../shared/agent-status/lifecycle/main-agent-status'
import { getWorktreeStatus } from '@/lib/workspace/activity/worktree-status'
import { selectWorktreeTitleActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import { selectLiveAgentStatusEntriesForWorktree } from '@/components/sidebar/workspace-card/activity/worktree-agent-row-selectors'
import { selectCoordinatorCardUnread } from '@/components/sidebar/workspace-card/activity/coordinator-card-unread'
import { selectWorkspaceShowsUnread } from '@/components/sidebar/workspace-card/slots/worktree-card-slot-rollup'
import {
  getWorkCoordinatorBinding,
  selectCoordinatorTab
} from '@/components/tab-bar/model/work-coordinator-binding'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { paneKeyTabId } from '@/store/slices/workspace-attention/workspace-live-markers'
import { isTabOnScreen, isWorkspaceOnScreen } from './agent-auto-ack-targets'
import { isWorktreeNotificationDeliveryMuted } from './worktree-notification-mute'

export type SidebarNotification = NotificationDispatchRequest & {
  worktreeId: string
  source: 'agent-task-complete' | 'terminal-bell'
}

function workingTitle(state: AppState, worktreeId: string, tab: TerminalTab): boolean {
  const summary = state.agentStatusByPaneKey.projection.summary(worktreeId)
  return (
    getWorktreeStatus([tab], [], state.ptyIdsByTabId, state.runtimePaneTitlesByTabId, {
      agentStatusPaneIdsByTabId: summary.agentStatusPaneIdsByTabId,
      stalePaneIdsByTabId: summary.stalePaneIdsByTabId,
      terminalLayoutsByTabId: state.terminalLayoutsByTabId,
      paneForegroundAgentByPaneKey: state.paneForegroundAgentByPaneKey
    }) === 'working'
  )
}

/** 状态先到时，只允许本轮运行过的会话认领这次侧栏转换。 */
export function recordWorkingSubjects(state: AppState, id: string, subjects: Set<string>): void {
  for (const entry of selectLiveAgentStatusEntriesForWorktree(state, id)) {
    if (entry.state === 'working') {
      subjects.add(entry.paneKey)
    }
  }
  if (selectWorktreeTitleActivityStatus(state, id) === 'working') {
    for (const tab of state.tabsByWorktree[id] ?? []) {
      if (workingTitle(state, id, tab)) {
        subjects.add(tab.id)
      }
    }
  }
}

export function notificationWorkingTurn(state: AppState, request: SidebarNotification) {
  const entry = request.paneKey && state.agentStatusByPaneKey.get(request.paneKey)
  if (entry) {
    return mainAgentState(entry) === 'working'
      ? (entry.turnStartedAt ?? entry.mainAgent?.stateStartedAt ?? entry.stateStartedAt)
      : null
  }
  const tabId = request.paneKey && paneKeyTabId(request.paneKey)
  const tab =
    tabId && state.tabsByWorktree[request.worktreeId]?.find((candidate) => candidate.id === tabId)
  return tab && workingTitle(state, request.worktreeId, tab) ? 'title' : null
}

export function sidebarShowsNotificationUnread(
  state: AppState,
  request: SidebarNotification
): boolean {
  const worktree = selectKnownWorktreeById(
    state,
    request.worktreeId,
    request.workspaceExecutionHostId ?? undefined
  )
  return (
    !!worktree &&
    (selectCoordinatorCardUnread(state, worktree) ?? selectWorkspaceShowsUnread(state, worktree))
  )
}

/** 工作区还可能因其他标签或手动标记而未读，投递须由原事件自己的标记支持。 */
export function notificationSubjectStillUnread(
  state: AppState,
  request: SidebarNotification,
  tabId: string | null
): boolean {
  const { worktreeId, paneKey } = request
  const host = request.workspaceExecutionHostId ?? undefined
  if (isWorktreeNotificationDeliveryMuted(state, worktreeId)) {
    return false
  }
  const worktree = selectKnownWorktreeById(state, worktreeId, host)
  if (!worktree) {
    return false
  }
  const binding = getWorkCoordinatorBinding(worktreeId, worktree.hostId)
  if (binding) {
    const tab = selectCoordinatorTab(state, worktreeId, binding)
    if (!tab || (tab.id !== tabId && !(tab.contentType === 'terminal' && tab.entityId === tabId))) {
      return false
    }
  }
  if (
    tabId
      ? isTabOnScreen(
          state,
          worktreeId,
          tabId,
          request.surface === 'agent-session' ? 'structured' : 'terminal'
        )
      : isWorkspaceOnScreen(state, worktreeId)
  ) {
    return false
  }
  if (request.source === 'terminal-bell') {
    return !!tabId && Boolean(state.unreadTerminalTabs[tabId])
  }
  return paneKey ? Boolean(state.unreadAgentCompletionPanes[paneKey]) : worktree.isUnread
}
