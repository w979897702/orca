import {
  SEAM_TAB_MAP_FIELDS,
  SEAM_BROWSER_TAB_FIELDS,
  SEAM_SCOPED_TAB_RECORD_FIELDS,
  SEAM_WORKSPACE_RECORD_FIELDS
} from '@/store/workspace-layout/seam-record-fields'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { ownWorkspaceKeys } from '@/lib/workspace/ownership/own-workspace-entries'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { NotificationDispatchResult } from '../../../shared/notifications/notification-settings-types'
import { selectWorktreeActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import { createWorktreeActivityChangeReader } from '@/components/sidebar/workspace-card/activity/worktree-activity-changes'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { isWorkspaceNotificationMutedBySidebarFilters } from './hidden-workspace-notification-mute'
import { AGENT_TASK_COMPLETE_NOTIFICATION_DETAIL_MAX_AGE_MS } from '@/components/terminal-pane/notifications/agent-task-complete-policy'
import {
  deliverAgentAttentionNotification,
  readAgentAttentionNotificationSound
} from './agent-attention-notification-delivery'
import {
  notificationSubjectStillUnread,
  notificationWorkingTurn,
  recordWorkingSubjects,
  sidebarShowsNotificationUnread,
  type SidebarNotification
} from './sidebar-notification-subject'

type Delivery = {
  notification: SidebarNotification
  tabId: string | null
  allowed?: (state: AppState) => boolean
  onResult?: (result: NotificationDispatchResult | null) => void
}

type Run = {
  working: boolean
  subjects: Set<string>
  bells: Map<string, string>
  pending?: Delivery
  senderTurn?: ReturnType<typeof notificationWorkingTurn>
  closedAt?: number
  expiry?: ReturnType<typeof setTimeout>
  scheduled?: boolean
}

function createSidebarNotificationGate() {
  const runs = new Map<string, Run>()
  const readChanges = createWorktreeActivityChangeReader()

  function discard(id: string, run: Run): void {
    clearTimeout(run.expiry)
    runs.delete(id)
    run.pending?.onResult?.(null)
  }

  function stillEligible(state: AppState, delivery: Delivery): boolean {
    return (
      notificationSubjectStillUnread(state, delivery.notification, delivery.tabId) &&
      (delivery.allowed?.(state) ?? true)
    )
  }

  function reconcile(state: AppState, id: string, run: Run): void {
    const delivery = run.pending
    if (!delivery) {
      return
    }
    const turn = notificationWorkingTurn(state, delivery.notification)
    if ((turn !== null && run.senderTurn !== turn) || !stillEligible(state, delivery)) {
      if (!run.working) {
        discard(id, run)
        return
      }
      run.pending = undefined
      if (turn === null && delivery.notification.paneKey) {
        run.subjects.delete(delivery.notification.paneKey)
        if (delivery.tabId) {
          run.subjects.delete(delivery.tabId)
        }
      }
      delivery.onResult?.(null)
      return
    }
    run.senderTurn = turn
    if (
      run.working ||
      run.scheduled ||
      !sidebarShowsNotificationUnread(state, delivery.notification)
    ) {
      return
    }
    // 同一次状态发布可能唤醒主控、确认已读或替换通知；等同步订阅处理完再交给系统。
    run.scheduled = true
    queueMicrotask(() => {
      run.scheduled = false
      if (runs.get(id) !== run || !run.pending) {
        return
      }
      const current = useAppStore.getState()
      if (selectWorktreeActivityStatus(current, id) === 'working') {
        return
      }
      const next = run.pending
      if (
        !stillEligible(current, next) ||
        isWorkspaceNotificationMutedBySidebarFilters(current, readRuntimeStatuses(), id)
      ) {
        discard(id, run)
        return
      }
      if (!sidebarShowsNotificationUnread(current, next.notification)) {
        return
      }
      run.pending = undefined
      discard(id, run)
      deliverAgentAttentionNotification(
        { ...next.notification, isActiveWorktree: current.activeWorktreeId === id },
        readAgentAttentionNotificationSound(current.settings ?? {}),
        next.onResult
      )
    })
  }

  function observe(state: AppState, id: string): void {
    let run = runs.get(id)
    if (selectWorktreeActivityStatus(state, id) === 'working') {
      if (!run?.working) {
        if (run) {
          discard(id, run)
        }
        run = { working: true, subjects: new Set(), bells: new Map() }
        runs.set(id, run)
      }
      recordWorkingSubjects(state, id, run.subjects)
    } else if (run?.working) {
      run.working = false
      run.closedAt = Date.now()
      // completion 与状态分开到达；仅为刚结束的运行保留认领机会，仍在跑的子会话没有时限。
      if (!run.pending) {
        run.expiry = setTimeout(
          discard,
          AGENT_TASK_COMPLETE_NOTIFICATION_DETAIL_MAX_AGE_MS,
          id,
          run
        )
      }
    }
    if (run) {
      reconcile(state, id, run)
    }
  }

  function sync(state: AppState, previous?: AppState): void {
    const changed = readChanges(state) ?? workspacesToResync(state, runs.keys())
    for (const id of changed) {
      observe(state, id)
    }
    // 读回执、静音或主控重启可发生在工作区活动状态不变时。
    for (const [id, run] of runs) {
      if (
        !run.working &&
        previous &&
        state.acknowledgedAgentsByPaneKey !== previous.acknowledgedAgentsByPaneKey
      ) {
        for (const key of run.subjects) {
          if (
            (state.acknowledgedAgentsByPaneKey[key] ?? 0) >
            (previous.acknowledgedAgentsByPaneKey[key] ?? 0)
          ) {
            run.subjects.delete(key)
          }
        }
      }
      if (previous && state.unreadTerminalTabs !== previous.unreadTerminalTabs) {
        for (const [pane, tab] of run.bells) {
          if (!state.unreadTerminalTabs[tab]) {
            run.bells.delete(pane)
          }
        }
      }
      if (run.pending && !changed.has(id)) {
        reconcile(state, id, run)
      }
    }
  }

  sync(useAppStore.getState())
  const stop = useAppStore.subscribeKeys(
    [
      ...workspaceOwnerKeys,
      'agentStatusByPaneKey',
      'agentStatusEpoch',
      ...SEAM_TAB_MAP_FIELDS,
      ...SEAM_BROWSER_TAB_FIELDS,
      'paneForegroundAgentByPaneKey',
      SEAM_SCOPED_TAB_RECORD_FIELDS[0],
      SEAM_SCOPED_TAB_RECORD_FIELDS[1],
      SEAM_SCOPED_TAB_RECORD_FIELDS[2],
      'structuredChatSleptAtByPaneKey',
      'wslHostStatuses',
      'acknowledgedAgentsByPaneKey',
      'unreadTerminalTabs',
      'unreadAgentCompletionPanes',
      'workspacesMarkedUnreadByUser',
      'notificationsMutedByWorktree',
      'activeView',
      ...SEAM_WORKSPACE_RECORD_FIELDS,
      'floatingWorkspacePath',
      'floatingWorkspacePanelOpen',
      'floatingWorkspaceEnabledForWindow',
      'workspaceSessionReady',
      'persistedUIReady'
    ],
    sync
  )
  // BEL 可能复用已有标记；在响铃时记录来源，延迟请求不能借用恢复的未读或之后的一轮运行。
  const stopBells = useAppStore
    .getState()
    .subscribeUnreadTerminalBells(({ worktreeId, paneKey, tabId }) => {
      const run = runs.get(worktreeId)
      if (run?.working) {
        run.bells.set(paneKey, tabId)
      } else {
        run?.bells.delete(paneKey)
      }
    })
  return {
    request(delivery: Delivery): boolean {
      const { worktreeId: id, paneKey } = delivery.notification
      const state = useAppStore.getState()
      // 完成事件也可能来自排在本订阅之前的同步监听器。
      observe(state, id)
      const run = runs.get(id)
      if (
        !run ||
        (run.closedAt !== undefined &&
          Date.now() - run.closedAt > AGENT_TASK_COMPLETE_NOTIFICATION_DETAIL_MAX_AGE_MS)
      ) {
        return false
      }
      const fromRun =
        delivery.notification.source === 'terminal-bell'
          ? !!paneKey && run.bells.delete(paneKey)
          : run.working ||
            (paneKey !== undefined && run.subjects.has(paneKey)) ||
            (delivery.tabId !== null && run.subjects.has(delivery.tabId))
      if (!fromRun || !stillEligible(state, delivery)) {
        return false
      }
      clearTimeout(run.expiry)
      run.pending?.onResult?.(null)
      run.pending = delivery
      run.senderTurn = notificationWorkingTurn(state, delivery.notification)
      reconcile(state, id, run)
      return true
    },
    stop() {
      stopBells()
      stop()
      for (const [id, run] of runs) {
        discard(id, run)
      }
    }
  }
}

function workspacesToResync(state: AppState, tracked: Iterable<string>): Set<string> {
  const ids = new Set([...tracked, ...ownWorkspaceKeys(state.tabsByWorktree)])
  for (const entry of state.agentStatusByPaneKey.values()) {
    if (entry.state === 'working') {
      const id =
        entry.worktreeId ?? state.agentStatusByPaneKey.projection.rowWorktree(entry.paneKey)
      if (id) {
        ids.add(id)
      }
    }
  }
  return ids
}

let gate: ReturnType<typeof createSidebarNotificationGate> | undefined

export function observeSidebarNotificationTransitions(): () => void {
  gate = createSidebarNotificationGate()
  return () => {
    gate?.stop()
    gate = undefined
  }
}

export function requestSidebarNotification(delivery: Delivery): boolean {
  return gate?.request(delivery) ?? false
}
