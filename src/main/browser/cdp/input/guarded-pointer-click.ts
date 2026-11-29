import type { WebContents } from 'electron'
import type { GuardedMouseClickParams } from '../../../../shared/rpc-contract/browser/browser-params'
import { activeRpcBrowserPagePicker } from '../../agent-browser/session-routing/person-pick-hold'
import { BrowserError } from '../../browser-error'
import { sendGuestCdpCommand } from '../debugger/guest-cdp-command'
import { assertExpectedPageUrlForStep } from './browser-expected-page-url'
import {
  cdpPointerStateFor,
  MULTI_CLICK_INTERVAL_MS,
  pressCdpPointerButton,
  releaseCdpPointerButton
} from './cdp-pointer-input'
import { assertPointerGeometry } from './pointer-geometry'

export async function dispatchGuardedClicks(wc: WebContents, params: GuardedMouseClickParams) {
  const state = cdpPointerStateFor(wc, activeRpcBrowserPagePicker())
  if (state.buttons !== 0) {
    throw new BrowserError('browser_pointer_busy', '鼠标按钮尚未释放。')
  }
  const count = params.mode === 'double' ? 2 : 1
  let firstPressAt = 0
  let completedClicks = 0
  let dispatchStarted = false
  try {
    for (let clickCount = 1; clickCount <= count; clickCount++) {
      await assertPointerGeometry(wc, state, params.expectedGeometry)
      assertExpectedPageUrlForStep()
      const now = performance.now()
      if (clickCount === 1) {
        firstPressAt = now
      } else if (now - firstPressAt > MULTI_CLICK_INTERVAL_MS) {
        throw new BrowserError('browser_double_click_timeout', '第二次按下已超过双击时限。')
      }
      const event = { ...params.expectedGeometry.point, button: 'left', clickCount }
      dispatchStarted = true
      pressCdpPointerButton(state, 'left', clickCount)
      await sendGuestCdpCommand(wc, 'Input.dispatchMouseEvent', {
        ...event,
        type: 'mousePressed',
        buttons: state.buttons
      })
      assertExpectedPageUrlForStep()
      await sendGuestCdpCommand(wc, 'Input.dispatchMouseEvent', {
        ...event,
        type: 'mouseReleased',
        buttons: 0
      })
      releaseCdpPointerButton(state, 'left')
      completedClicks++
    }
    return { completedClicks, released: true }
  } catch (error) {
    if (!dispatchStarted) {
      throw error
    }
    // 第一击可能已生效，调用方不能把此错误当作零输入的几何拒绝来重试。
    throw new BrowserError('browser_click_incomplete', '组合点击未完成，请先核对页面状态。', {
      completedClicks,
      buttonMayBeDown: state.buttons !== 0,
      causeCode: error instanceof BrowserError ? error.code : 'browser_cdp_error'
    })
  }
}
