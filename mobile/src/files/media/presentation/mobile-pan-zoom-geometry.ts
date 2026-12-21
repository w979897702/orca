import {
  type PanZoomInsets,
  type PanZoomPoint,
  type PanZoomSize,
  type PanZoomView,
  containPanZoomView,
  getFittedPanZoomView
} from '../../../../../src/shared/document-preview/pan-zoom-view'

export type Geometry = {
  content: PanZoomSize
  viewport: PanZoomSize
  fitScale: number
  insets?: PanZoomInsets
}
export type Pinch = { mid: PanZoomPoint; distance: number }
// Rotation can leave a panned view past the new edges, and insets move the fitted one, so contain against the current geometry.
export function containedView(view: PanZoomView | null, g: Geometry): PanZoomView {
  return containPanZoomView(view ?? getFittedPanZoomView(g.content), g)
}

export function pinchOf(points: PanZoomPoint[]): Pinch {
  const [a, b] = points
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }
}
