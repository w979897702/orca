import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import {
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth,
  selectRightSidebarActivityBarWidth,
  selectRightSidebarOccupiedWidth
} from './right-sidebar-width'
import { useWindowWidth } from './use-window-width'

/** The widest the panel may be now, and the width to draw. The saved width is not changed. */
export function useRightSidebarPanelWidth(workOccupied?: number): {
  maxWidth: number
  renderedWidth: number
} {
  const windowWidth = useWindowWidth()
  const chosen = useAppStoreKey('rightSidebarWidthChosen')
  const savedWidth = useAppStoreKey('rightSidebarWidth')
  // `orca plugin shot --width` sizes the panel for one capture, so it may cover the left column.
  const captureWidth = usePluginViewCaptureStore((s) => s.panelWidth)
  const occupiedWidth = useAppStore(
    captureWidth === null ? selectRightSidebarOccupiedWidth : selectRightSidebarActivityBarWidth
  )
  if (workOccupied !== undefined && captureWidth === null) {
    const maxWidth = Math.max(320, Math.min(520, (windowWidth ?? 1280) - workOccupied - 552 - 18))
    const width = !chosen && (savedWidth === 350 || savedWidth === 280) ? 360 : savedWidth
    return { maxWidth, renderedWidth: Math.max(320, Math.min(maxWidth, width)) }
  }
  return {
    maxWidth: computeMaxRightSidebarPanelWidth(windowWidth, occupiedWidth),
    renderedWidth: clampRightSidebarPanelWidth(
      captureWidth ?? savedWidth,
      windowWidth,
      occupiedWidth
    )
  }
}
