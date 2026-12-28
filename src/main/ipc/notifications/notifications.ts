import { completionGate } from '../../notifications/agent-completion-notification-gate'
import { BaseWindow, app, Notification, ipcMain, powerMonitor } from 'electron'
import { readDesktopAwayState } from '../../notifications/desktop-away-state'
import type { Store } from '../../persistence/loading-store/store'
import type * as Notice from '#shared/notifications/notification-settings-types'
import { isNotificationAttentionAcknowledgement } from '#shared/notifications/notification-settings-types'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { setTrayAttention } from '../../tray/system-tray'
import * as routing from './notification-owner-routing'
import { isMainWindowVisible } from '../../window/visibility/main-window-visibility'
import { closeNativeAnnouncements } from './native-notification-lifecycle'
import { removeReadMacosNotifications } from './macos-notification-center'
import type { NotificationDeliveryService } from '../../notifications/notification-delivery-service'
import * as registry from '../../notifications/announced-notification-registry'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import { isStructuredAttentionRead } from '#shared/agent-session/view/agent-session-attention'
import { registerStructuredPromptSettleHandlers } from './structured-prompt-settle-ipc'
import { isOwnerWorkPane } from '../../bots/team-share/work-person'

const NOTIFICATION_PERMISSION_IPC_CHANNELS = [
  'notifications:openSystemSettings',
  'notifications:getPermissionStatus',
  'notifications:probeDelivery'
] as const

let stopCompletionGate: (() => void) | undefined
let stopRuntimeAttentionEvents: (() => void) | undefined
let stopSettledPromptEvents: (() => void) | undefined

export function registerNotificationHandlers(store: Store, runtime?: OrcaRuntimeService): void {
  ipcMain.removeHandler('notifications:getDesktopAwayState')
  ipcMain.handle('notifications:getDesktopAwayState', () => readDesktopAwayState(powerMonitor))

  for (const channel of NOTIFICATION_PERMISSION_IPC_CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  registerLazyIpcHandleGroup(NOTIFICATION_PERMISSION_IPC_CHANNELS, async (ipc) => {
    const { registerNotificationPermissionHandlers } = await import('./notification-permission-ipc')
    registerNotificationPermissionHandlers(store, ipc)
  })

  const gate = runtime && completionGate(runtime)
  stopCompletionGate?.()
  stopCompletionGate = function stop() {
    app.off('will-quit', stop)
    gate?.dispose('desktop')
  }
  app.once('will-quit', stopCompletionGate)
  const announced = registry.createAnnouncedNotificationRegistry()

  const discardEvictedAnnouncements = (
    entries: readonly registry.AnnouncedNotification[]
  ): void => {
    closeNativeAnnouncements(entries)
    for (const entry of entries) {
      if (entry.paneKey && !entry.pendingOnly) {
        removeReadMacosNotifications(entry.paneKey, [entry], false)
      }
    }
  }

  const retireAnnouncements = (
    retired: readonly registry.AnnouncedNotification[],
    paneKeys: string[] = []
  ): number => {
    const dismissed = closeNativeAnnouncements(retired)
    const byPane = new Map<string, registry.AnnouncedNotification[]>(
      paneKeys.map((paneKey) => [paneKey, []])
    )
    for (const entry of retired) {
      gate?.dismiss(entry.id)
      if (entry.paneKey && !entry.pendingOnly) {
        const entries = byPane.get(entry.paneKey) ?? []
        entries.push(entry)
        byPane.set(entry.paneKey, entries)
      }
      if (!entry.origin && !entry.pendingOnly) {
        runtime?.dismissMobileNotification(entry.id)
      }
    }
    for (const [paneKey, entries] of byPane) {
      removeReadMacosNotifications(paneKey, entries, !announced.hasUnpositionedSubject(paneKey))
    }
    return dismissed
  }

  const acknowledge = (
    acknowledgement: Notice.NotificationAttentionAcknowledgement,
    executionHost?: Notice.NotificationDispatchRequest['executionHost']
  ): Notice.NotificationDismissResult => {
    if (!isNotificationAttentionAcknowledgement(acknowledgement)) {
      return { dismissed: 0 }
    }
    const retired = announced.takeAcknowledged(acknowledgement, executionHost)
    if (executionHost) {
      runtime?.retireNotificationAttention?.(acknowledgement, executionHost)
    }
    return { dismissed: retireAnnouncements(retired) }
  }
  stopRuntimeAttentionEvents?.()
  stopRuntimeAttentionEvents = runtime?.onClientEvent?.(
    (event) => {
      if (event.type === 'notificationAttentionAcknowledged') {
        acknowledge(event.acknowledgement)
      }
    },
    { consumesTerminalSideEffects: false }
  )
  stopSettledPromptEvents?.()
  // An answered prompt retires the banner its viewer kept, whichever device answered it.
  stopSettledPromptEvents = runtime?.onStructuredPromptsSettled?.((state) => {
    retireAnnouncements(announced.takeSettledPrompts(state))
  })

  ipcMain.removeHandler('notifications:acknowledgeAttention')
  ipcMain.handle(
    'notifications:acknowledgeAttention',
    (
      _event,
      acknowledgement: Notice.NotificationAttentionAcknowledgement,
      executionHost?: Notice.NotificationDispatchRequest['executionHost']
    ) => acknowledge(acknowledgement, executionHost)
  )

  ipcMain.removeHandler('notifications:dismiss')
  ipcMain.handle(
    'notifications:dismiss',
    (
      _event,
      ids: string[],
      paneKeys?: string[],
      reads?: Notice.StructuredNotificationRead[]
    ): Notice.NotificationDismissResult => {
      const retired = new Map<string, registry.AnnouncedNotification>()
      for (const id of ids.filter(
        (id) =>
          typeof id === 'string' &&
          id.length > 0 &&
          !id.startsWith('agent-attention:') &&
          !announced.isBounded(id) &&
          (!paneKeys?.length || !announced.hasAnnouncement({ notificationId: id }))
      )) {
        retired.set(id, { id })
      }
      for (const paneKey of Array.isArray(paneKeys) ? paneKeys : []) {
        if (typeof paneKey !== 'string') {
          continue
        }
        const read = Array.isArray(reads)
          ? reads.find((item) => isStructuredAttentionRead(item) && item.paneKey === paneKey)
          : undefined
        const entries = announced.take(paneKey, read)
        for (const entry of entries) {
          retired.set(entry.id, entry)
        }
        if (read) {
          runtime?.retireNotificationAttention?.({ reads: [read] }, read.executionHost)
        }
      }
      return {
        dismissed: retireAnnouncements(
          [...retired.values()],
          paneKeys?.filter((key) => typeof key === 'string')
        )
      }
    }
  )

  let deliveryServicePromise: Promise<NotificationDeliveryService> | null = null
  const getDeliveryService = (): Promise<NotificationDeliveryService> => {
    if (!deliveryServicePromise) {
      deliveryServicePromise = Promise.all([
        import('../../notifications/notification-delivery-service'),
        import('./notification-authorization-status'),
        import('./notification-permission-probe'),
        import('./native-notification-delivery'),
        import('../../external-conversations/external-conversation-links'),
        import('#shared/bots/core/bot-lookup-index'),
        import('#shared/bots/groups/bot-group'),
        import('#shared/agent-session/view/chat-pane-address'),
        import('#shared/workspace/identity/person-workspace-key')
      ]).then(
        ([
          { createNotificationDeliveryService: createService },
          { readNotificationAuthorizationStatus },
          { recordNotificationDeliveryOutcome },
          { deliverNativeNotification },
          { sessionRepliesInSlack },
          { createBotLookupIndex },
          { isBotGroupMemberSession },
          { chatPaneKeySessionId },
          { physicalWorkspaceOf }
        ]) => {
          const botLookup = createBotLookupIndex(() => store.getBots())
          return createService({
            completionGate: gate,
            readNotificationSettings: () => store.getSettings().notifications,
            findActiveWindow: (request) => routing.findNotificationTargetWindow(request, runtime),
            isActiveWorktree: (request, win) => routing.isNotificationActive(request, win, runtime),
            isWindowVisible: isMainWindowVisible,
            isAppFocused: () => BaseWindow.getFocusedWindow() !== null,
            setTrayAttention,
            isNotificationSupported: () => Notification.isSupported(),
            dispatchMobileNotification: runtime?.dispatchMobileNotification ?? null,
            readAuthorizationStatus: readNotificationAuthorizationStatus,
            recordDeliveryOutcome: recordNotificationDeliveryOutcome,
            deliverNative: (args, notificationOptions, settings) =>
              deliverNativeNotification(args, notificationOptions, settings, runtime),
            platform: process.platform,
            now: () => Date.now(),
            wasRead: announced.wasRead,
            promptWasSettled: announced.promptWasSettled,
            repliesInSlack: (sessionId) => sessionRepliesInSlack(store, sessionId),
            isBotSession: (request) => {
              if (request.surface !== 'agent-session') {
                return false
              }
              const sessionId =
                request.structuredOrigin?.sessionId ??
                (request.paneKey ? chatPaneKeySessionId(request.paneKey) : null)
              return (
                isBotGroupMemberSession(sessionId) ||
                (!request.executionHost &&
                  [request.structuredOrigin?.scope.workspaceId, request.worktreeId].some(
                    (id) => id !== undefined && botLookup.byHome(physicalWorkspaceOf(id)) !== null
                  ))
              )
            },
            reserveNative: (request) => {
              if (!request.notificationId || (!request.paneKey && !request.worktreeId)) {
                return undefined
              }
              const reservation = announced.reserveNative(
                request.paneKey ?? `worktree:${request.worktreeId}`,
                request.notificationId,
                request.structuredOrigin,
                request
              )
              discardEvictedAnnouncements(reservation.evicted)
              return reservation
            },
            recordAnnounced: (request) => {
              if (request.notificationId && (request.paneKey || request.worktreeId)) {
                if (!request.viewedPrompt && announced.wasRead(request)) {
                  retireAnnouncements([
                    {
                      id: request.notificationId,
                      origin: request.structuredOrigin,
                      paneKey: request.paneKey
                    }
                  ])
                  return
                }
                discardEvictedAnnouncements(
                  announced.record(
                    request.paneKey ?? `worktree:${request.worktreeId}`,
                    request.notificationId,
                    request.structuredOrigin,
                    request
                  )
                )
              }
            }
          })
        }
      )
    }
    return deliveryServicePromise
  }

  registerStructuredPromptSettleHandlers(runtime, (paneKey) =>
    retireAnnouncements(announced.takeViewedPrompts(paneKey))
  )

  ipcMain.removeHandler('notifications:dispatch')
  ipcMain.handle(
    'notifications:dispatch',
    async (
      event,
      args: Notice.NotificationDispatchRequest
    ): Promise<Notice.NotificationDispatchResult> => {
      if (
        runtime &&
        !args.executionHost &&
        args.paneKey &&
        !isOwnerWorkPane(runtime, args.paneKey, args.worktreeId)
      ) {
        return { delivered: false, reason: 'host-muted' }
      }
      const deliveryService = await getDeliveryService()
      return deliveryService.dispatch(
        routing.scopeNotificationRequestToOwner(event.sender, args, runtime)
      )
    }
  )

  ipcMain.removeHandler('notifications:resolveSoundPath')
  ipcMain.removeHandler('notifications:loadSound')
  registerLazyIpcHandleGroup(
    ['notifications:resolveSoundPath', 'notifications:loadSound'],
    async (ipc) => {
      const { registerNotificationSoundHandlers } = await import('./notification-sound-ipc')
      registerNotificationSoundHandlers(store, ipc)
    }
  )
}
