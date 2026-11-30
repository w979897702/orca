import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultNotificationSettings } from '../../shared/notifications/notification-settings-defaults'
import { createNotificationDeliveryService } from './notification-delivery-service'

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
