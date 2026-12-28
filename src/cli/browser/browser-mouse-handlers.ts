import { followUpServerFlag } from '../hosts/remote-server-selection'
import { isRecord } from '#shared/validation/record'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { getBrowserCommandTarget } from './browser-command-target'
import { RuntimeClientError } from '../runtime/connection/types'
import { BROWSER_MOUSE_CLICK_EXPECT_URL_CAPABILITY } from '../../shared/browser/runtime/browser-runtime-capabilities'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  getOptionalMouseButtonFlag,
  getOptionalNumberFlag,
  getOptionalNonNegativeIntegerFlag,
  getRequiredFiniteNumber,
  getRequiredStringFlag
} from '../arguments/flags'
import {
  atomicMouseClickIncompatibleMessage,
  dispatchPositionedMouseButton,
  getOptionalMouseClickButtonFlag,
  getOptionalMousePositionFlags
} from './browser-interact-flags'

const mouseButtonHandler =
  (method: 'browser.mouseDown' | 'browser.mouseUp', verb: 'pressed' | 'released'): CommandHandler =>
  async ({ flags, client, cwd, json }) => {
    const button = getOptionalMouseButtonFlag(flags, 'button')
    const position = getOptionalMousePositionFlags(flags)
    if (method === 'browser.mouseDown' && flags.has('expect-geometry')) {
      if (position.x !== undefined) {
        throw new RuntimeClientError('invalid_argument', '几何校验按下使用当前指针位置')
      }
      const expectedGeometry = readMouseJsonFlag(flags, 'expect-geometry')
      const target = await getBrowserCommandTarget(flags, cwd, client)
      const result = await client.call<unknown>('browser.mouseDownGuarded', {
        button,
        ...target,
        expectedGeometry
      })
      printResult(result, json, () => '已按下鼠标')
      return
    }
    const runtimeCapabilities =
      position.x !== undefined
        ? ((await client.call<RuntimeStatus>('status.get')).result.capabilities ?? [])
        : undefined
    const target = await getBrowserCommandTarget(flags, cwd, client, { runtimeCapabilities })
    const result = await dispatchPositionedMouseButton({
      client,
      method,
      button,
      position,
      target,
      runtimeCapabilities,
      serverFlag: followUpServerFlag(flags)
    })
    printResult(result, json, () =>
      position.x !== undefined
        ? `Mouse button ${button ?? 'left'} ${verb} at ${position.x},${position.y}`
        : `Mouse button ${button ?? 'left'} ${verb}`
    )
  }

function readMouseJsonFlag(flags: Map<string, string | boolean>, name: string): unknown {
  const raw = getRequiredStringFlag(flags, name)
  try {
    return JSON.parse(raw)
  } catch {
    throw new RuntimeClientError('invalid_argument', `--${name} 需要有效的 JSON`)
  }
}

export const BROWSER_MOUSE_HANDLERS: Record<string, CommandHandler> = {
  'mouse click': async ({ flags, client, cwd, json }) => {
    if (['expect-geometry', 'mode', 'hold-ms', 'double-timing'].some((name) => flags.has(name))) {
      if (flags.has('x') || flags.has('y') || flags.has('button')) {
        throw new RuntimeClientError('invalid_argument', '几何校验点击使用当前指针位置和左键')
      }
      const expectedGeometry = readMouseJsonFlag(flags, 'expect-geometry')
      const mode = getRequiredStringFlag(flags, 'mode')
      const target = await getBrowserCommandTarget(flags, cwd, client)
      const result = await client.call<unknown>('browser.mouseClickGuarded', {
        ...target,
        expectedGeometry,
        doubleTiming: flags.has('double-timing')
          ? readMouseJsonFlag(flags, 'double-timing')
          : undefined,
        holdMs: getOptionalNonNegativeIntegerFlag(flags, 'hold-ms'),
        mode
      })
      printResult(result, json, (value) => {
        if (!isRecord(value) || typeof value.completedClicks !== 'number') {
          throw new RuntimeClientError(
            'incompatible_runtime',
            '运行端未返回已完成的点击次数，请先核对页面状态。'
          )
        }
        return `已完成 ${value.completedClicks} 次点击`
      })
      return
    }
    const x = getRequiredFiniteNumber(flags, 'x')
    const y = getRequiredFiniteNumber(flags, 'y')
    const button = getOptionalMouseClickButtonFlag(flags)
    const runtimeCapabilities = (await client.call<RuntimeStatus>('status.get')).result.capabilities
    const target = await getBrowserCommandTarget(flags, cwd, client, {
      requiredExpectUrlCapability: BROWSER_MOUSE_CLICK_EXPECT_URL_CAPABILITY,
      runtimeCapabilities
    })
    if (!runtimeCapabilities?.includes(BROWSER_MOUSE_CLICK_EXPECT_URL_CAPABILITY)) {
      throw new RuntimeClientError(
        'incompatible_runtime',
        atomicMouseClickIncompatibleMessage(followUpServerFlag(flags))
      )
    }
    const result = await client.call<unknown>('browser.mouseClick', {
      x,
      y,
      button,
      ...target
    })
    printResult(result, json, () => `Mouse ${button ?? 'left'} clicked at ${x},${y}`)
  },
  'mouse move': async ({ flags, client, cwd, json }) => {
    const x = getRequiredFiniteNumber(flags, 'x')
    const y = getRequiredFiniteNumber(flags, 'y')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.mouseMove', { x, y, ...target })
    printResult(result, json, () => `Mouse moved to ${x},${y}`)
  },
  'mouse down': mouseButtonHandler('browser.mouseDown', 'pressed'),
  'mouse up': mouseButtonHandler('browser.mouseUp', 'released'),
  'mouse wheel': async ({ flags, client, cwd, json }) => {
    const dy = getRequiredFiniteNumber(flags, 'dy')
    const dx = getOptionalNumberFlag(flags, 'dx')
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const result = await client.call<unknown>('browser.mouseWheel', { dy, dx, ...target })
    printResult(result, json, () => `Mouse wheel scrolled dy=${dy}${dx != null ? ` dx=${dx}` : ''}`)
  }
}
