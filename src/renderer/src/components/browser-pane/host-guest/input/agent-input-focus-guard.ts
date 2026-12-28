import { webviewRegistry } from '@/lib/browser/guest/webview-registry'
import { findBrowserClientPageWebview } from '../client-pages/browser-client-page-renderer-installation'

// Main brackets agent guest input; restore the user’s element afterward because guest/CDP focus would otherwise retain their keyboard.

// Why: the input's own focus move can reach this renderer just after the end message.
const LATE_FOCUS_RECHECK_MS = 50
// Why: an end message lost with a crashed main-side command must not pin the shared state.
const ABANDONED_GUARD_MS = 30_000

const releasesByToken = new Map<string, () => void>()
// Refuse agent presses and guest focus moves during composition; either ends the user's unfinished text.
let composingElement: Element | null = null
// Overlapping guards share the first user element; later activeElement values may belong to agent-focused guests.
let inFlight = 0
let userElement: Element | null = null
// The guarded guests and the user's element: the only places agent input sends focus.
const agentFocusTargets = new Set<EventTarget>()

function settle(): void {
  inFlight -= 1
  if (inFlight === 0) {
    userElement = null
    agentFocusTargets.clear()
  }
}

/** Agent input bounces window blur/focus through its guest while a guard is open; the user did not leave the window. */
export function isAgentInputMovingFocus(): boolean {
  return inFlight > 0
}

export function isAgentInputFocusTarget(target: EventTarget | null): boolean {
  return target !== null && agentFocusTargets.has(target)
}

function isUserComposing(): boolean {
  return (
    composingElement?.isConnected === true &&
    composingElement === document.activeElement &&
    document.hasFocus()
  )
}

/** Tracks the window's open IME composition, by the terminal tracker's rules; returns the unsubscribe. */
export function watchUserComposition(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }
  const onStart = (event: Event): void => {
    if (event.target instanceof Element) {
      composingElement = event.target
    }
  }
  // Nonempty updates can begin composition without start; Sogou/fcitx empty updates do not end an open candidate popup.
  const onUpdate = (event: Event): void => {
    if (event instanceof CompositionEvent && event.data !== '') {
      onStart(event)
    }
  }
  const clear = (): void => {
    composingElement = null
  }
  const onEnd = (event: Event): void => {
    if (event.target === composingElement) {
      clear()
    }
  }
  // Non-composing input clears missed endings; composition-owned Cangjie Backspace must keep the guard active.
  const onInput = (event: Event): void => {
    if (!(event instanceof InputEvent && event.isComposing)) {
      onEnd(event)
    }
  }
  const listeners: [string, (event: Event) => void][] = [
    ['compositionstart', onStart],
    ['compositionupdate', onUpdate],
    ['compositionend', onEnd],
    ['input', onInput],
    ['focusout', onEnd]
  ]
  for (const [type, listener] of listeners) {
    document.addEventListener(type, listener, true)
  }
  window.addEventListener('blur', clear)
  return () => {
    for (const [type, listener] of listeners) {
      document.removeEventListener(type, listener, true)
    }
    window.removeEventListener('blur', clear)
    clear()
  }
}

/** Refuses the input while the user composes; otherwise holds their focus until the input ends. */
export function beginAgentInputFocusGuard(
  browserPageId: string,
  token: string,
  checkOnly = false
): 'ready' | 'composing' {
  const webview = webviewRegistry.get(browserPageId) ?? findBrowserClientPageWebview(browserPageId)
  if (!webview?.isConnected) {
    return 'ready'
  }
  const alreadyFocused = document.activeElement === webview
  // 已连接的 webview 即使 display:none，Chromium 也会在按下时把焦点移入它。
  if (!alreadyFocused && isUserComposing()) {
    return 'composing'
  }
  if (checkOnly || (alreadyFocused && inFlight === 0)) {
    return 'ready'
  }
  if (inFlight === 0) {
    userElement = document.activeElement
    if (userElement) {
      agentFocusTargets.add(userElement)
    }
  }
  inFlight += 1
  agentFocusTargets.add(webview)
  const previous = userElement
  const restore = (): void => {
    if (document.activeElement !== webview) {
      return
    }
    if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) {
      previous.focus({ preventScroll: true })
    } else {
      webview.blur()
    }
  }
  const abandoned = setTimeout(() => endAgentInputFocusGuard(token), ABANDONED_GUARD_MS)
  releasesByToken.set(token, () => {
    clearTimeout(abandoned)
    restore()
    setTimeout(() => {
      restore()
      settle()
    }, LATE_FOCUS_RECHECK_MS)
  })
  return 'ready'
}

export function endAgentInputFocusGuard(token: string): void {
  const release = releasesByToken.get(token)
  releasesByToken.delete(token)
  release?.()
}

export function clearAgentInputFocusGuards(): void {
  for (const release of releasesByToken.values()) {
    release()
  }
  releasesByToken.clear()
}
