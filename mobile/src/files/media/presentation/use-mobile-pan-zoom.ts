import { type Geometry, type Pinch, containedView, pinchOf } from './mobile-pan-zoom-geometry'
import type React from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  type PanZoomInsets,
  type PanZoomPoint,
  type PanZoomSize,
  type PanZoomView,
  getPanZoomFitScale,
  getPanZoomViewOffset,
  panView,
  zoomViewAt
} from '../../../../../src/shared/document-preview/pan-zoom-view'
import { useBackClaim } from '../../../navigation/use-back-claim'

const DOUBLE_TAP_MS = 300
const TAP_SLOP_PX = 10
const DOUBLE_TAP_ZOOM = 2.5
const SWIPE_COMMIT_PX = 56
// Past the last image the drag still follows the finger, but only this far.
const SWIPE_END_RESISTANCE = 0.3

export type MobilePanZoomInsets = PanZoomInsets & { topCornerWidth?: number }

type Tap = { at: number; point: PanZoomPoint }
// `sideways` is null until the drag leaves tap slop and picks an axis.
type Swipe = { start: PanZoomPoint; sideways: boolean | null }

/** In a set of images: what a sideways swipe at fit steps to. Null at that end. */
export type MobilePanZoomSwipe = { onPrevious: (() => void) | null; onNext: (() => void) | null }

export type MobilePanZoom = {
  setCanvas: (canvas: HTMLDivElement | null) => void
  handlers: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
  >
  /** Rendered pixels per content unit; 1 is actual size. */
  pull: PanZoomPoint | null
  scale: number
  offset: PanZoomPoint | null
}

/** One pointer stream handles pinch, pan, double-tap and gallery swipes, including in Android WebView. */
export function useMobilePanZoom(
  content: PanZoomSize | null,
  upscale: boolean,
  insets?: MobilePanZoomInsets,
  swipe?: MobilePanZoomSwipe | null,
  onDismiss?: () => void
): MobilePanZoom {
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState<PanZoomSize | null>(null)
  // null is the fitted view, so it follows the screen through rotation.
  const [manualView, setManualView] = useState<PanZoomView | null>(null)
  const pointers = useRef(new Map<number, PanZoomPoint>())
  const pinch = useRef<Pinch | null>(null)
  const tap = useRef<{
    start: PanZoomPoint
    moved: boolean
    panToTop: number
    view: PanZoomView | null
  } | null>(null)
  const lastTap = useRef<Tap | null>(null)
  const swiping = useRef<Swipe | null>(null)
  const [swipeX, setSwipeX] = useState(0)
  // Why a ref: callers pass fresh closures every render, and a step must not rebuild the handlers.
  const swipeRef = useRef(swipe)
  useLayoutEffect(() => {
    swipeRef.current = swipe
  }, [swipe])

  const [pull, setPull] = useState<PanZoomPoint | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  const fitted = (manualView?.zoom ?? 1) <= 1.01

  const [viewContent, setViewContent] = useState(content)
  if (viewContent?.width !== content?.width || viewContent?.height !== content?.height) {
    setViewContent(content)
    setManualView(null)
  }

  useEffect(() => {
    if (!canvas) {
      return
    }
    // observe() delivers the initial size, so no synchronous measure is needed.
    const observer = new ResizeObserver(() =>
      setViewport({ width: canvas.clientWidth, height: canvas.clientHeight })
    )
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [canvas])

  const geometry = useMemo<Geometry | null>(() => {
    if (!content || !viewport) {
      return null
    }
    let fitScale = getPanZoomFitScale(content, viewport, undefined, upscale)
    if (insets?.topCornerWidth) {
      // A narrow image can extend between the controls. Wider images must fit below them.
      const gap = viewport.width - insets.left - insets.right - 2 * insets.topCornerWidth
      const below = getPanZoomFitScale(content, viewport, 0, upscale, insets)
      fitScale = Math.min(fitScale, Math.max(below, gap / content.width))
    }
    return { content, viewport, fitScale, insets }
  }, [content, viewport, upscale, insets])
  const view = geometry ? containedView(manualView, geometry) : null

  // While zoomed, Back returns to fit; on iOS this also stops the full-screen back swipe from eating a pan.
  useBackClaim(
    manualView && manualView.zoom !== 1
      ? () => {
          setManualView(null)
          return true
        }
      : null
  )

  // A pinch can shrink past fit. Only zoomed-in images need the horizontal drag to pan.
  const swipeable = Boolean(swipe) && (manualView?.zoom ?? 1) <= 1

  const handlers = useMemo<MobilePanZoom['handlers']>(() => {
    const local = (event: React.PointerEvent<HTMLDivElement>): PanZoomPoint => {
      const rect = event.currentTarget.getBoundingClientRect()
      return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }
    const zoomAt = (from: PanZoomView, nextZoom: number, anchor: PanZoomPoint, g: Geometry) =>
      zoomViewAt({ ...g, view: from, nextZoom, anchor, contain: true })
    const toggleZoom = (point: PanZoomPoint, g: Geometry): void => {
      setManualView((current) => {
        // A drag at fit leaves a view at zoom 1; that still counts as fitted, so zoom in from where it sits.
        if (current && current.zoom !== 1) {
          return null
        }
        // Prefer actual size when it is a real step up from fit; otherwise a fixed magnification.
        const actual = 1 / g.fitScale
        return zoomAt(containedView(current, g), actual > 1.5 ? actual : DOUBLE_TAP_ZOOM, point, g)
      })
    }
    const endPointer = (event: React.PointerEvent<HTMLDivElement>): void => {
      if (!pointers.current.delete(event.pointerId)) {
        return
      }
      const swiped = swiping.current
      if (swiped && pointers.current.size === 0) {
        swiping.current = null
        if (swiped.sideways) {
          setSwipeX(0)
          const dx = local(event).x - swiped.start.x
          if (event.type === 'pointerup' && Math.abs(dx) >= SWIPE_COMMIT_PX) {
            const step = dx < 0 ? swipeRef.current?.onNext : swipeRef.current?.onPrevious
            step?.()
          }
        }
      }
      pinch.current = pointers.current.size === 2 ? pinchOf([...pointers.current.values()]) : null
      if (event.type !== 'pointerup') {
        tap.current = null
        setPull(null)
        return
      }
      if (pointers.current.size > 0 || !tap.current) {
        return
      }
      const { start, moved, panToTop } = tap.current
      tap.current = null
      const point = local(event)
      const dx = point.x - start.x
      const dy = point.y - start.y
      if (onDismiss && dy - panToTop > 120 && dy > 2 * Math.abs(dx)) {
        onDismiss()
        return
      }
      setPull(null)
      if (moved || Math.hypot(dx, dy) > TAP_SLOP_PX) {
        lastTap.current = null
        return
      }
      if (!geometry) {
        onDismiss?.()
        return
      }
      const now = event.timeStamp
      const previous = lastTap.current
      if (
        previous &&
        now - previous.at < DOUBLE_TAP_MS &&
        Math.hypot(start.x - previous.point.x, start.y - previous.point.y) < TAP_SLOP_PX * 3
      ) {
        lastTap.current = null
        toggleZoom(start, geometry)
        return
      }
      lastTap.current = { at: now, point: start }
      if (onDismiss) {
        closeTimer.current = setTimeout(onDismiss, DOUBLE_TAP_MS)
      }
    }
    return {
      onPointerDown: (event) => {
        if (event.button !== 0 || (!geometry && !onDismiss && !swipeable)) {
          return
        }
        clearTimeout(closeTimer.current)
        event.currentTarget.setPointerCapture(event.pointerId)
        const point = local(event)
        pointers.current.set(event.pointerId, point)
        if (pointers.current.size > 1) {
          lastTap.current = null
          setPull(null)
        }
        const offset =
          view &&
          geometry &&
          getPanZoomViewOffset(view, geometry.viewport, geometry.fitScale * view.zoom)
        tap.current =
          pointers.current.size === 1
            ? { start: point, moved: false, panToTop: Math.max(0, -(offset?.y ?? 0)), view }
            : null
        pinch.current = pointers.current.size === 2 ? pinchOf([...pointers.current.values()]) : null
        // A second finger turns the gesture into a pinch for good.
        swiping.current =
          swipeable && pointers.current.size === 1 ? { start: point, sideways: null } : null
        setSwipeX(0)
      },
      onPointerMove: (event) => {
        const last = pointers.current.get(event.pointerId)
        if (!last) {
          return
        }
        const point = local(event)
        pointers.current.set(event.pointerId, point)
        if (
          tap.current &&
          Math.hypot(point.x - tap.current.start.x, point.y - tap.current.start.y) > TAP_SLOP_PX
        ) {
          tap.current.moved = true
        }
        const previousPinch = pinch.current
        if (previousPinch && pointers.current.size === 2 && geometry) {
          const next = pinchOf([...pointers.current.values()])
          pinch.current = next
          setManualView((current) => {
            const from = containedView(current, geometry)
            // Zoom by the spread and carry the content under the old midpoint to the new one.
            return zoomViewAt({
              ...geometry,
              view: from,
              nextZoom: from.zoom * (next.distance / previousPinch.distance),
              anchor: previousPinch.mid,
              target: next.mid,
              contain: true
            })
          })
          return
        }
        if (pointers.current.size !== 1) {
          return
        }
        const drag = swiping.current
        if (drag) {
          const dx = point.x - drag.start.x
          const dy = point.y - drag.start.y
          if (drag.sideways === null && Math.hypot(dx, dy) > TAP_SLOP_PX) {
            drag.sideways = Math.abs(dx) > Math.abs(dy)
          }
          if (drag.sideways) {
            setSwipeX(dx)
            return
          }
        }
        if (!geometry) {
          return
        }
        if (onDismiss && tap.current) {
          const x = point.x - tap.current.start.x
          const y = point.y - tap.current.start.y
          if (fitted) {
            if (tap.current.moved) {
              setPull({ x, y })
            }
          } else if (tap.current.view) {
            const from = tap.current.view
            const { fitScale, content, viewport, insets } = geometry
            setManualView(panView(from, { x, y }, fitScale * from.zoom, content, viewport, insets))
            const overscroll = y - tap.current.panToTop
            setPull(
              overscroll > TAP_SLOP_PX && y > 2 * Math.abs(x) ? { x: 0, y: overscroll } : null
            )
          }
          return
        }
        const delta = { x: point.x - last.x, y: point.y - last.y }
        setManualView((current) => {
          const from = containedView(current, geometry)
          return panView(
            from,
            delta,
            geometry.fitScale * from.zoom,
            geometry.content,
            geometry.viewport,
            geometry.insets
          )
        })
      },
      onPointerUp: endPointer,
      onPointerCancel: endPointer
    }
  }, [geometry, swipeable, fitted, onDismiss, view])

  const scale = geometry && view ? geometry.fitScale * view.zoom : 0
  const offset = geometry && view ? getPanZoomViewOffset(view, geometry.viewport, scale) : null
  const hasNeighbor = Boolean(swipeX < 0 ? swipe?.onNext : swipe?.onPrevious)
  return {
    pull,
    setCanvas,
    handlers,
    scale,
    offset: offset && {
      x: offset.x + (hasNeighbor ? swipeX : swipeX * SWIPE_END_RESISTANCE),
      y: offset.y
    }
  }
}
