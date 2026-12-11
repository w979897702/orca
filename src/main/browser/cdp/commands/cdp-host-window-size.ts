import { BrowserWindow, type WebContents } from 'electron'
import type { WindowDipSize } from './cdp-capture-scale'

/** DIP size of the host window a webview guest draws into; top-level pages resize for capture. */
export function readHostWindowDipSize(webContents: WebContents): WindowDipSize | null {
  try {
    const host = webContents.hostWebContents
    const window = host && !host.isDestroyed() ? BrowserWindow.fromWebContents(host) : null
    if (!window || window.isDestroyed()) {
      return null
    }
    const normal = window.isMinimized() ? window.getNormalBounds() : null
    const [width, height] = normal ? [normal.width, normal.height] : window.getContentSize()
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      return null
    }
    return { width, height }
  } catch {
    return null
  }
}
