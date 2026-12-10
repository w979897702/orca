import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { hostConnectionEpoch } from '../../query/host-status-query'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { BrowserScreencastFrameMetadata } from '../screencast/browser-screencast-protocol'
import { shouldSurfaceBrowserError } from '../screencast/mobile-browser-frame-state'
import { browserPointerMove, browserPointerWheel } from './mobile-browser-command-operations'
import type { BrowserPageParams } from './use-mobile-browser-request'
import {
  accumulateBrowserWheelDelta,
  computeBrowserFrameGeometry,
  type BrowserPoint,
  type BrowserTouchLayout,
  type BrowserZoomState
} from './browser-touch-geometry'

// 手指在此范围内滑动时继续滚动原位置，移得更远时重新定位滚动区域。
const WHEEL_POINTER_RADIUS_CSS_PX = 64

type PendingWheelCommand = {
  base: BrowserPageParams
  point: BrowserPoint
  gestureId: number
  dx: number
  dy: number
}

type WheelPointerPosition = {
  page: string
  gestureId: number
  point: BrowserPoint
  connectionEpoch: string
}

type BrowserWheelQueueArgs = {
  client: RpcClient | null
  frameMetadataRef: { current: BrowserScreencastFrameMetadata | null }
  layoutRef: { current: BrowserTouchLayout | null }
  pageParams: () => BrowserPageParams | null
  setError: Dispatch<SetStateAction<string | null>>
  zoomRef: { current: BrowserZoomState }
}

// Remember per host client whether browser.mouseWheel honors inline x/y coordinates (false on older hosts).
const positionedWheelEpoch = new WeakMap<RpcClient, string>()

// Retires queued wheel work with its pane/client so departed owners cannot drain into a live one.
export function useMobileBrowserWheelQueue(args: BrowserWheelQueueArgs) {
  const { client, frameMetadataRef, layoutRef, pageParams, setError, zoomRef } = args
  const pendingWheelCommandRef = useRef<PendingWheelCommand | null>(null)
  const lastMoveRef = useRef<WheelPointerPosition | null>(null)
  const wheelCommandInFlightRef = useRef(false)
  const commandGenerationRef = useRef(0)
  const commandsMountedRef = useRef(false)
  const lastWarnedGestureIdRef = useRef<number | null>(null)
  const wheelRemainderRef = useRef<{ page: string; gestureId: number; dx: number; dy: number }>({
    page: '',
    gestureId: -1,
    dx: 0,
    dy: 0
  })

  useLayoutEffect(() => {
    commandsMountedRef.current = true
    lastMoveRef.current = null
    lastWarnedGestureIdRef.current = null
    wheelRemainderRef.current = { page: '', gestureId: -1, dx: 0, dy: 0 }
    return () => {
      commandsMountedRef.current = false
      commandGenerationRef.current += 1
      pendingWheelCommandRef.current = null
      lastMoveRef.current = null
      wheelCommandInFlightRef.current = false
      wheelRemainderRef.current = { page: '', gestureId: -1, dx: 0, dy: 0 }
    }
  }, [client, pageParams])

  const flushPendingWheelCommand = useCallback(() => {
    if (!commandsMountedRef.current || wheelCommandInFlightRef.current) {
      return
    }
    const pending = pendingWheelCommandRef.current
    if (!pending || !client) {
      return
    }
    pendingWheelCommandRef.current = null
    wheelCommandInFlightRef.current = true
    const generation = commandGenerationRef.current
    void (async () => {
      try {
        const { base, gestureId, point } = pending
        const lastMove = lastMoveRef.current
        const connectionEpoch = hostConnectionEpoch(client)
        if (client.getState() !== 'connected') {
          return
        }
        if (
          positionedWheelEpoch.get(client) !== connectionEpoch &&
          (lastMove?.connectionEpoch !== connectionEpoch ||
            lastMove.page !== base.page ||
            lastMove.gestureId !== gestureId ||
            Math.hypot(point.x - lastMove.point.x, point.y - lastMove.point.y) >
              WHEEL_POINTER_RADIUS_CSS_PX)
        ) {
          lastMoveRef.current = null
          const moveReply = await browserPointerMove.request(client, { ...base, ...point })
          browserPointerMove.interpret(moveReply)
          if (
            generation !== commandGenerationRef.current ||
            connectionEpoch !== hostConnectionEpoch(client) ||
            client.getState() !== 'connected'
          ) {
            return
          }
          lastMoveRef.current = { page: base.page, gestureId, point, connectionEpoch }
        }
        const wheelReply = await browserPointerWheel.request(client, {
          ...base,
          ...point,
          dx: pending.dx,
          dy: pending.dy
        })
        const wheelResult: unknown = browserPointerWheel.interpret(wheelReply)
        if (
          connectionEpoch === hostConnectionEpoch(client) &&
          typeof wheelResult === 'object' &&
          wheelResult !== null &&
          'positioned' in wheelResult &&
          wheelResult.positioned === true
        ) {
          positionedWheelEpoch.set(client, connectionEpoch)
        }
        if (generation === commandGenerationRef.current) {
          setError(null)
        }
      } catch (error) {
        // Scroll bursts race navigation; keep the live stream, but log non-transient failures for diagnostics.
        const message = error instanceof Error ? error.message : String(error)
        if (
          generation === commandGenerationRef.current &&
          shouldSurfaceBrowserError(message) &&
          lastWarnedGestureIdRef.current !== pending.gestureId
        ) {
          lastWarnedGestureIdRef.current = pending.gestureId
          console.warn('[mobile-browser] mouseWheel failed:', message)
        }
      } finally {
        if (generation === commandGenerationRef.current) {
          wheelCommandInFlightRef.current = false
          flushPendingWheelCommand()
        }
      }
    })()
  }, [client])

  const sendWheel = useCallback(
    (point: BrowserPoint, screenDx: number, screenDy: number, gestureId: number) => {
      const base = pageParams()
      if (!commandsMountedRef.current || !client || !base) {
        return
      }
      const geometry = computeBrowserFrameGeometry(layoutRef.current, frameMetadataRef.current)
      const prev = wheelRemainderRef.current
      const sameBurst = prev.page === base.page && prev.gestureId === gestureId
      const { delta, remainder } = accumulateBrowserWheelDelta(
        screenDx,
        screenDy,
        sameBurst ? prev : { dx: 0, dy: 0 },
        geometry,
        zoomRef.current.scale
      )
      wheelRemainderRef.current = { page: base.page, gestureId, ...remainder }
      if (delta.dx === 0 && delta.dy === 0) {
        return
      }
      const pending = pendingWheelCommandRef.current
      pendingWheelCommandRef.current =
        pending && pending.base.page === base.page && pending.gestureId === gestureId
          ? {
              base,
              point,
              gestureId,
              dx: pending.dx + delta.dx,
              dy: pending.dy + delta.dy
            }
          : { base, point, gestureId, ...delta }
      flushPendingWheelCommand()
    },
    [client, flushPendingWheelCommand, pageParams]
  )

  return { commandGenerationRef, commandsMountedRef, sendWheel }
}
