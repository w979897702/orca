import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultNotificationSettings } from '#shared/notifications/notification-settings-defaults'
import type { NotificationDispatchRequest } from '#shared/notifications/notification-settings-types'
import { createAnnouncedNotificationRegistry } from './announced-notification-registry'
import { createNotificationDeliveryService } from './notification-delivery-service'

const scope = {
  executionHostId: 'local',
  wslDistro: null,
  workspaceId: 'ws',
  workspaceKind: 'folder'
} as const
const request: NotificationDispatchRequest = {
  source: 'agent-task-complete',
  agentState: 'blocked',
  notificationId: 'prompt:p1',
  paneKey: 'chat:s1',
  worktreeId: 'ws',
  isActiveWorktree: true,
  viewedPrompt: true,
  structuredOrigin: {
    scope,
    sessionId: 's1',
    cause: { kind: 'prompt', promptId: 'p1' },
    journalCursor: { epoch: 'e1', sequence: 5 }
  }
}
const view = {
  paneKey: 'chat:s1',
  sessionId: 's1',
  scope,
  observedCursor: { epoch: 'e1', sequence: 9 }
}

// #55144: the user's view read already covers the prompt raised in the active workspace.
function viewedPromptDelivery(suppressWhenFocused: boolean) {
  const announced = createAnnouncedNotificationRegistry()
  announced.take('chat:s1', view)
  const deliverNative = vi.fn(() => ({ delivered: true }) as const)
  const dispatchMobileNotification = vi.fn()
  const service = createNotificationDeliveryService({
    readNotificationSettings: () => ({ ...getDefaultNotificationSettings(), suppressWhenFocused }),
    findActiveWindow: () => null,
    isAppFocused: () => false,
    isWindowVisible: () => true,
    setTrayAttention: () => {},
    isNotificationSupported: () => true,
    dispatchMobileNotification,
    readAuthorizationStatus: async () => 'authorized',
    recordDeliveryOutcome: () => {},
    deliverNative,
    platform: 'linux',
    now: () => 1,
    wasRead: announced.wasRead,
    promptWasSettled: announced.promptWasSettled,
    reserveNative: (dispatched) =>
      announced.reserveNative('chat:s1', 'prompt:p1', dispatched.structuredOrigin, dispatched),
    recordAnnounced: (dispatched) => {
      if (dispatched.viewedPrompt || !announced.wasRead(dispatched)) {
        announced.record('chat:s1', 'prompt:p1', dispatched.structuredOrigin, dispatched)
      }
    }
  })
  return { announced, service, deliverNative, dispatchMobileNotification }
}

it('alerts this desktop, not phones, on a viewed prompt when focus suppression is off', () => {
  const { announced, service, deliverNative, dispatchMobileNotification } =
    viewedPromptDelivery(false)
  expect(service.dispatch(request)).toEqual({ delivered: true })
  expect(deliverNative).toHaveBeenCalledOnce()
  expect(dispatchMobileNotification).not.toHaveBeenCalled()
  // The next view of the chat leaves the banner up.
  expect(announced.take('chat:s1', view)).toEqual([])
})

it('treats a viewed prompt as read when focus suppression is on', () => {
  const { service, deliverNative } = viewedPromptDelivery(true)
  expect(service.dispatch(request)).toEqual({ delivered: false, reason: 'already-read' })
  expect(deliverNative).not.toHaveBeenCalled()
})

it('keeps no banner for a prompt answered before its dispatch arrived', () => {
  const { announced, service, deliverNative } = viewedPromptDelivery(false)
  announced.takeSettledPrompts({
    scope,
    sessionId: 's1',
    pendingPromptIds: [],
    journalCursor: { epoch: 'e1', sequence: 7 }
  })
  expect(service.dispatch(request)).toEqual({ delivered: false, reason: 'already-read' })
  expect(deliverNative).not.toHaveBeenCalled()
  expect(announced.hasAnnouncement(request)).toBe(false)
})
afterEach(() => vi.unstubAllGlobals())

it('仅转发已投递的桌面通知和测试通知，Webhook 等待响应期间即可返回', async () => {
  const settings = {
    ...getDefaultNotificationSettings(),
    agentTaskComplete: false,
    webhookUrl: 'https://push.example.test/device'
  }
  const requests: Request[] = []
  const response = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', (url: URL, options: RequestInit) => {
    requests.push(new Request(url, options))
    return response.promise
  })
  let displayed = false
  const service = createNotificationDeliveryService({
    readNotificationSettings: () => settings,
    findActiveWindow: () => null,
    isAppFocused: () => false,
    isWindowVisible: () => false,
    setTrayAttention: () => {},
    isNotificationSupported: () => true,
    dispatchMobileNotification: null,
    readAuthorizationStatus: async () => 'authorized',
    recordDeliveryOutcome: () => {},
    deliverNative: () => ({ delivered: displayed }),
    now: () => 10_000,
    platform: 'linux'
  })

  expect(service.dispatch({ source: 'test' })).toEqual({ delivered: false })
  displayed = true
  expect(service.dispatch({ source: 'agent-task-complete', agentState: 'done' })).toEqual({
    delivered: false,
    reason: 'source-disabled'
  })
  expect(service.dispatch({ source: 'test' })).toEqual({ delivered: true })
  expect(
    service.dispatch({
      source: 'agent-task-complete',
      agentState: 'done',
      agentTurnOutcome: 'failure',
      awaitingUser: true
    })
  ).toEqual({ delivered: true })
  for (const webhookUrl of ['', 'not a URL', 'file:///tmp/orca']) {
    settings.webhookUrl = webhookUrl
    expect(service.dispatch({ source: 'test' })).toEqual({ delivered: true })
  }

  response.resolve(new Response(null, { status: 204 }))
  expect(
    requests.map((request) => [request.url, request.method, request.headers.get('Content-Type')])
  ).toEqual([
    ['https://push.example.test/device', 'POST', 'application/json'],
    ['https://push.example.test/device', 'POST', 'application/json']
  ])
  expect(await requests[0].json()).toEqual({
    title: 'Orca notifications are on',
    body: 'This is a test notification from Orca.',
    group: 'Orca',
    level: 'timeSensitive'
  })
  expect((await requests[1].json()).title).toContain('failed')
})
