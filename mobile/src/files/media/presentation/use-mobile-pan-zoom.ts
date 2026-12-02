import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type PanZoomInsets,
  type PanZoomPoint,
  type PanZoomSize,
  type PanZoomView,
  containPanZoomView,
  getFittedPanZoomView,
  getPanZoomFitScale,
  getPanZoomViewOffset,
  panView,
  zoomViewAt
} from '../../../../../src/shared/document-preview/pan-zoom-view'
import { useBackClaim } from '../../../navigation/use-back-claim'

const DOUBLE_TAP_MS = 300
const TAP_SLOP_PX = 10
const DOUBLE_TAP_ZOOM = 2.5

type Geometry = {
  content: PanZoomSize
  viewport: PanZoomSize
  fitScale: number
  insets?: PanZoomInsets
}
type Pinch = { mid: PanZoomPoint; distance: number }
type Tap = { at: number; point: PanZoomPoint }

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

// Rotation can leave a panned view past the new edges, and insets move the fitted one, so contain against the current geometry.
function containedView(view: PanZoomView | null, g: Geometry): PanZoomView {
  return containPanZoomView(view ?? getFittedPanZoomView(g.content), g)
}

function pinchOf(points: PanZoomPoint[]): Pinch {
  const [a, b] = points
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }
}

/** Fit, pinch zoom at the fingers, drag to pan and double-tap to zoom, with pointer events so Android gets it too. */
export function useMobilePanZoom(
  content: PanZoomSize | null,
  upscale: boolean,
  insets?: PanZoomInsets,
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

  const geometry = useMemo<Geometry | null>(
    () =>
      content && viewport
        ? {
            content,
            viewport,
            fitScale: getPanZoomFitScale(content, viewport, undefined, upscale),
            insets
          }
        : null,
    [content, viewport, upscale, insets]
  )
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
        if (event.button !== 0 || (!geometry && !onDismiss)) {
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
      },
      onPointerMove: (event) => {
        const last = pointers.current.get(event.pointerId)
        if (!last || !geometry) {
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
        if (previousPinch && pointers.current.size === 2) {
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
        if (onDismiss && tap.current) {
          const x = point.x - tap.current.start.x
          const y = point.y - tap.current.start.y
          if (fitted) {
            if (tap.current.moved) {
              setPull({ x, y })
            }
          } else if (tap.current.view) {
            const from = tap.current.view
            setManualView(
              panView(
                from,
                { x, y },
                geometry.fitScale * from.zoom,
                geometry.content,
                geometry.viewport
              )
            )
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
  }, [geometry, fitted, onDismiss, view])

  const scale = geometry && view ? geometry.fitScale * view.zoom : 0
  return {
    pull,
    setCanvas,
    handlers,
    scale,
    offset: geometry && view ? getPanZoomViewOffset(view, geometry.viewport, scale) : null
  }
}
