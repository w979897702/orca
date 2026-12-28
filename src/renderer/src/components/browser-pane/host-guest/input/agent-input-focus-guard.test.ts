// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { webviewRegistry } from '../../../../lib/browser/guest/webview-registry'
import { beginAgentInputFocusGuard, watchUserComposition } from './agent-input-focus-guard'

it('同窗已连接的后台页受组字保护，失焦后回到原输入框也能结束漏报的组字', () => {
  const input = document.createElement('input')
  const page = document.createElement('webview')
  page.style.display = 'none'
  document.body.append(input, page)
  const webview = document.querySelector<Electron.WebviewTag>('webview')!
  webviewRegistry.set('page', webview)
  const unwatch = watchUserComposition()
  const check = () => beginAgentInputFocusGuard('page', 'probe', true)
  const start = () => input.dispatchEvent(new CompositionEvent('compositionstart'))
  try {
    input.focus()
    start()
    expect(check()).toBe('composing')
    webview.remove()
    expect(check()).toBe('ready')
    document.body.append(webview)
    expect(check()).toBe('composing')

    input.blur()
    input.focus()
    expect(check()).toBe('ready')

    start()
    expect(check()).toBe('composing')
    window.dispatchEvent(new Event('blur'))
    expect(check()).toBe('ready')
  } finally {
    unwatch()
    webviewRegistry.delete('page')
    input.remove()
    webview.remove()
  }
})
