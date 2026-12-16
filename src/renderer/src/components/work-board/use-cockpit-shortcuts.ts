import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isEditableTarget, INPUT_PROXY_SELECTOR } from '@/lib/text-input/focus/editable-target'
import { useEffect, useEffectEvent } from 'react'
import { trackBoardUsage } from './work-board-rpc'

type CockpitKey = 'Slash' | 'KeyD' | 'KeyN'

export function cockpitShortcutTitle(label: string, code: CockpitKey) {
  const key = code === 'Slash' ? '/' : code.slice(3)
  return `${label} (${key})`
}

export function pinnedShortcut(index: number) {
  if (index >= 5) {
    return undefined
  }
  return getShortcutPlatform() === 'darwin'
    ? ['⌘', '⌥', String(index + 1)]
    : ['Ctrl', 'Alt', String(index + 1)]
}

export function useCockpitShortcuts(
  active: boolean,
  cockpit: boolean,
  selectPinned: (index: number) => boolean,
  move: (step: number) => string | undefined,
  actions: Record<CockpitKey, (() => void) | undefined>
) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier =
      getShortcutPlatform() === 'darwin'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented ||
      document.body.hasAttribute('data-modal-overlay-open') ||
      (event.target instanceof Element &&
        event.target.closest('[role="dialog"], [role="menu"], [role="listbox"]'))
    ) {
      return
    }
    if (modifier && event.altKey && /^Digit[1-5]$/.test(event.code)) {
      if (!event.repeat && selectPinned(Number(event.code.slice(-1)) - 1)) {
        event.preventDefault()
        event.stopPropagation()
        trackBoardUsage('switchWork', 'hotkey')
      }
      return
    }
    if (
      !cockpit ||
      event.altKey ||
      isEditableTarget(event.target) ||
      (event.target instanceof Element &&
        event.target.closest(
          `${INPUT_PROXY_SELECTOR}, .xterm, [data-workspace-composer-root], [data-native-chat-root], [data-work-board-workspace]`
        ))
    ) {
      return
    }
    const shortcuts: Record<string, (() => void) | undefined> = actions
    const action = shortcuts[event.code]
    if (!event.metaKey && !event.ctrlKey && action) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        action()
      }
      return
    }
    if (!modifier || (event.code !== 'BracketLeft' && event.code !== 'BracketRight')) {
      return
    }
    if (move(event.code === 'BracketRight' ? 1 : -1)) {
      trackBoardUsage('switchWork', 'hotkey')
      event.preventDefault()
      event.stopPropagation()
    }
  })
  useEffect(() => {
    if (!active) {
      return
    }
    window.addEventListener('keydown', handleShortcut, true)
    return () => window.removeEventListener('keydown', handleShortcut, true)
  }, [active])
}
