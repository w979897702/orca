import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isEditableTarget, INPUT_PROXY_SELECTOR } from '@/lib/text-input/focus/editable-target'
import { useEffect, useEffectEvent } from 'react'
import { trackBoardUsage } from './work-board-rpc'

type CockpitKey = 'Slash' | 'KeyJ' | 'KeyD' | 'KeyN'

export function cockpitShortcutTitle(label: string, code: CockpitKey) {
  const key = code === 'Slash' ? '/' : code.slice(3)
  return `${label} (${key})`
}

export function useCockpitShortcuts(
  cockpit: boolean,
  move: (step: number) => string | undefined,
  actions: Record<CockpitKey, (() => void) | undefined>
) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier =
      getShortcutPlatform() === 'darwin'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented ||
      isEditableTarget(event.target) ||
      document.body.hasAttribute('data-modal-overlay-open') ||
      (event.target instanceof Element &&
        event.target.closest(
          `${INPUT_PROXY_SELECTOR}, .xterm, [role="dialog"], [role="menu"], [role="listbox"], [data-workspace-composer-root], [data-native-chat-root], [data-work-board-workspace]`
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
    if (!cockpit) {
      return
    }
    window.addEventListener('keydown', handleShortcut, true)
    return () => window.removeEventListener('keydown', handleShortcut, true)
  }, [cockpit])
}
