import { expect, it } from 'vitest'
import { routeRuntimeBrowserClientAutomation } from './runtime-browser-client-automation'
import type { RuntimeBrowserPageRegistry } from './runtime-browser-page-registry'
import type { BrowserHostLeaseRegistry } from '../../browser-host/leases/browser-host-lease-registry'
import {
  BrowserClientAutomationResult,
  readGuardedClickImeReceipt
} from '#shared/browser/client-hosting/browser-client-automation-protocol'
import {
  BrowserClientPageCommandError,
  browserClientPageCommandFailure
} from '../../../browser/client-pages/execution/browser-client-page-command-failure'

async function legacyResponse(
  method: string,
  response: BrowserClientAutomationResult,
  params: Record<string, unknown> = {}
) {
  return routeRuntimeBrowserClientAutomation({
    method,
    params: { page: 'page', ...params },
    caller: undefined,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the selected-page route reads only getPage.
    pages: {
      getPage: () => ({
        browserPageId: 'page',
        workspaceId: 'workspace',
        placement: {
          browserHostClientId: 'client',
          browserHostGeneration: 1,
          pageHostGeneration: 1
        }
      })
    } as unknown as RuntimeBrowserPageRegistry,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the completion route reads only authority identity and the issued promise.
    leases: {
      authorityRuntimeId: 'runtime',
      authorityEpoch: 1,
      clientPageInitializations: { lease: () => undefined },
      issueClientPageCommand: () => ({ result: Promise.resolve(response) })
    } as unknown as BrowserHostLeaseRegistry,
    resolveWorkspace: async () => ({ id: 'workspace' })
  })
}

function legacyReply(method: string, value: unknown) {
  return legacyResponse(method, { status: 'completed', value })
}

it('托管页往返保留可重试的零派发回执，旧端缺少证据时不补写回执', async () => {
  const method = 'browser.mouseClickGuarded'
  const code = 'browser_user_composing'
  const data = {
    retryable: true,
    dispatched: false,
    completedClicks: 0,
    released: true,
    buttonMayBeDown: false
  }
  const guardedClickImeReceipt = readGuardedClickImeReceipt(method, code, {
    ...data,
    pageText: 'private'
  })
  const failure = browserClientPageCommandFailure(
    new BrowserClientPageCommandError(code, { guardedClickImeReceipt }),
    new AbortController().signal
  )
  const wire = BrowserClientAutomationResult.parse(JSON.parse(JSON.stringify(failure)))
  await expect(legacyResponse(method, wire)).rejects.toHaveProperty('data', data)
  await expect(
    legacyResponse(method, { status: 'failed', errorCode: code })
  ).rejects.toHaveProperty('data', undefined)
})

function failed(detail: string) {
  return browserClientPageCommandFailure(
    new BrowserClientPageCommandError('browser_error', { detail }),
    new AbortController().signal
  )
}

it.each([
  ['https://kagi.com/search?q=one&token=frame-secret', 'https://kagi.com/search?q=one'],
  ['https://example.com/frame?token=ordinary', 'https://example.com/frame?token=ordinary']
])(
  'redacts a legacy upload frame receipt while preserving ordinary documents: %s',
  async (frameUrl, safe) => {
    expect(await legacyReply('browser.upload', { uploaded: 1, frameUrl })).toEqual({
      handled: true,
      result: { uploaded: 1, frameUrl: safe }
    })
  }
)

it('redacts typed legacy navigation and action receipts at the host boundary', async () => {
  const raw = 'https://kagi.com/search?q=one&token=legacy-secret'
  expect(await legacyReply('browser.reload', { url: raw, title: raw, checkedUrl: raw })).toEqual({
    handled: true,
    result: {
      url: 'https://kagi.com/search?q=one',
      title: 'https://kagi.com/search?q=one',
      checkedUrl: 'https://kagi.com/search?q=one'
    }
  })
  expect(
    await legacyReply('browser.click', {
      clicked: '#go',
      effects: {
        url: raw,
        title: raw,
        newTabs: [{ url: raw }],
        popups: [{ action: 'blocked', origin: raw }],
        downloads: [{ filename: 'report', origin: raw }],
        blockedPrint: { origin: raw },
        passkeyRequest: { origin: raw },
        body: raw
      }
    })
  ).toEqual({
    handled: true,
    result: {
      clicked: '#go',
      effects: {
        url: 'https://kagi.com/search?q=one',
        title: 'https://kagi.com/search?q=one',
        newTabs: [{ url: 'https://kagi.com/search?q=one' }],
        popups: [{ action: 'blocked', origin: 'https://kagi.com/search?q=one' }],
        downloads: [{ filename: 'report', origin: 'https://kagi.com/search?q=one' }],
        blockedPrint: { origin: 'https://kagi.com/search?q=one' },
        passkeyRequest: { origin: 'https://kagi.com/search?q=one' },
        body: raw
      }
    }
  })
})

it.each([
  ['https://kagi.com/search?q=one&token=legacy-secret', 'ERR_FAILED'],
  [
    'https://example.com/',
    "ERR_BLOCKED_BY_CLIENT (-20) loading 'https://kagi.com/search?q=one&token=legacy-secret'"
  ],
  [
    'https://example.com/',
    "ERR_FAILED loading 'HTTPS://www.KAGI.com/search?q=one&%74oken=legacy'quoted-secret'"
  ],
  ['kagi.com/search?token=legacy-secret&q=one', 'ERR_CONNECTION_CLOSED']
])('returns a safe legacy navigation failure for %s', async (url, detail) => {
  const response = failed(`Failed to navigate browser page page: ${detail}`)
  await expect(legacyResponse('browser.goto', response, { url })).rejects.toMatchObject({
    code: 'browser_error',
    message: 'Private navigation failed.'
  })
})
