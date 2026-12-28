import type { WebContents } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import type { GuardedMouseClickParams } from '#shared/rpc-contract/browser/browser-params'
import { activeRpcBrowserPagePicker } from '../../agent-browser/session-routing/person-pick-hold'
import { BrowserError } from '../../browser-error'
import { sendGuestCdpCommand } from '../debugger/guest-cdp-command'
import { assertExpectedPageUrlForStep } from './browser-expected-page-url'
import {
  cdpPointerStateFor,
  type CdpPointerState,
  MULTI_CLICK_INTERVAL_MS,
  pressCdpPointerButton,
  releaseCdpPointerButton
} from './cdp-pointer-input'
import { assertPointerGeometry } from './pointer-geometry'

async function waitUntil(deadline: number): Promise<void> {
  while (performance.now() < deadline) {
    await delay(Math.ceil(deadline - performance.now()))
  }
}

export function idlePointerForGuardedClick(wc: WebContents): CdpPointerState {
  const state = cdpPointerStateFor(wc, activeRpcBrowserPagePicker())
  if (state.buttons !== 0) {
    throw new BrowserError('browser_pointer_busy', '鼠标按钮尚未释放。')
  }
  return state
}

export async function dispatchGuardedClicks(
  wc: WebContents,
  params: GuardedMouseClickParams,
  focusForPress: () => Promise<() => void>
) {
  const state = idlePointerForGuardedClick(wc)
  const frame = wc.mainFrame
  let documentLost = false
  const invalidate = (): void => {
    documentLost = true
  }
  const navigation = (event: Electron.WebContentsDidStartNavigationEventParams): void => {
    if (event.isMainFrame && !event.isSameDocument) {
      invalidate()
    }
  }
  function checkDocument(): void {
    if (
      documentLost ||
      wc.isDestroyed() ||
      wc.isCrashed() ||
      frame.detached ||
      wc.mainFrame !== frame ||
      wc.isLoadingMainFrame() ||
      !wc.debugger.isAttached()
    ) {
      throw new BrowserError('browser_cdp_error', '点击期间原文档或调试连接已失效。')
    }
    assertExpectedPageUrlForStep()
  }
  const count = params.mode === 'double' ? 2 : 1
  const minimumHoldMs = params.doubleTiming?.holdMs ?? params.holdMs
  let firstPressAt = 0
  let completedClicks = 0
  let dispatchStarted = false
  let releaseAttempted = false
  let heldMs: number | undefined
  let releaseFocus: (() => void) | undefined
  wc.on('did-start-navigation', navigation)
  wc.on('did-navigate', invalidate)
  wc.debugger.on('detach', invalidate)
  try {
    for (let clickCount = 1; clickCount <= count; clickCount++) {
      releaseAttempted = false
      // 首帧、效果快照或双击间隔内，用户都可能开始新一轮组字。
      releaseFocus = await focusForPress()
      await assertPointerGeometry(wc, state, params.expectedGeometry)
      checkDocument()
      const event = { ...params.expectedGeometry.point, button: 'left', clickCount }
      let confirmedAt: number | undefined
      let pressAttempted = false
      const sendPointer = (type: 'mousePressed' | 'mouseReleased') =>
        sendGuestCdpCommand(
          wc,
          'Input.dispatchMouseEvent',
          {
            ...event,
            type,
            buttons: type === 'mousePressed' ? 1 : 0
          },
          undefined,
          {
            beforePointerSend: (actualType) => {
              checkDocument()
              if (actualType === 'mousePressed') {
                const now = performance.now()
                if (clickCount === 1) {
                  firstPressAt = now
                } else if (now - firstPressAt >= MULTI_CLICK_INTERVAL_MS) {
                  throw new BrowserError(
                    'browser_double_click_timeout',
                    '第二次按下已超过双击时限。'
                  )
                }
                dispatchStarted = true
                pressAttempted = true
                pressCdpPointerButton(state, 'left', clickCount)
              } else if (actualType === 'mouseReleased') {
                releaseAttempted = true
                if (confirmedAt !== undefined && params.holdMs !== undefined) {
                  heldMs = performance.now() - confirmedAt
                }
              }
            }
          }
        )
      try {
        await sendPointer('mousePressed')
        confirmedAt = performance.now()
        if (minimumHoldMs !== undefined) {
          await waitUntil(confirmedAt + minimumHoldMs)
        }
      } finally {
        // 按下的回执可能丢失。只向原文档释放一次，几何变化不妨碍清理。
        if (pressAttempted) {
          checkDocument()
          await sendPointer('mouseReleased')
          releaseCdpPointerButton(state, 'left')
        }
      }
      completedClicks++
      releaseFocus()
      releaseFocus = undefined
      if (clickCount === 1 && params.doubleTiming) {
        await waitUntil(performance.now() + params.doubleTiming.gapMs)
      }
    }
    return { completedClicks, released: true, ...(heldMs !== undefined && { heldMs }) }
  } catch (error) {
    const composingBeforePress =
      !dispatchStarted && error instanceof BrowserError && error.code === 'browser_user_composing'
    if (!dispatchStarted && !composingBeforePress) {
      throw error
    }
    throw new BrowserError(
      'browser_click_incomplete',
      composingBeforePress
        ? '准备点击时用户开始组字，尚未派发鼠标输入，组字结束后可直接重试。'
        : '组合点击未完成，请先核对页面状态。',
      {
        ...(composingBeforePress && { retryable: true, dispatched: false }),
        completedClicks,
        released: state.buttons === 0,
        buttonMayBeDown: state.buttons !== 0,
        releaseAttempted,
        causeCode: error instanceof BrowserError ? error.code : 'browser_cdp_error'
      }
    )
  } finally {
    releaseFocus?.()
    wc.off('did-start-navigation', navigation)
    wc.off('did-navigate', invalidate)
    wc.debugger.off('detach', invalidate)
  }
}
