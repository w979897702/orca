import { mobileNativeChatVisualDocumentMessage } from '../../session/native-chat/visual/mobile-native-chat-visual-frame-contract'
import { translate } from '../../i18n/mobile-i18n'

export const LOCAL_HTML_FRAME_PATH = '/local-html-preview-frame'
export type LocalHtmlFrameHost = 'shell' | 'srcdoc'
export const FRAME_HANDSHAKE_MS = 5_000
const FRAME_RENDER_MS = 30_000

export function frameTimeoutError() {
  return new Error(
    translate('browser.localHtml.frameTimeout', 'The preview took too long to respond.')
  )
}

// sandbox 的不透明源不能读取父页面创建的 blob URL。只把 Blob 送入子框架，由它创建和释放 URL。
export const LOCAL_HTML_FRAME_DOCUMENT = `<!doctype html><meta charset="utf-8">
<script>
addEventListener('message', function connect(event) {
  if (event.source !== parent || event.data !== 'orca-local-html-port' || !event.ports[0]) return
  removeEventListener('message', connect)
  const port = event.ports[0]
  port.onmessage = ({data}) => {
    if (data.blob) port.postMessage(URL.createObjectURL(data.blob))
    else if (data.revoke) URL.revokeObjectURL(data.revoke)
    else if (typeof data.html === 'string') {
      document.open()
      document.write(data.html)
      document.close()
      port.postMessage('rendered')
    }
  }
  port.postMessage('ready')
})
</script>`

export async function connectLocalHtmlFrame(
  target: Window,
  host: LocalHtmlFrameHost,
  title: string,
  signal: AbortSignal
) {
  signal.throwIfAborted()
  const { port1, port2 } = new MessageChannel()
  const close = () => port1.close()
  signal.addEventListener('abort', close, { once: true })
  // 加载器按依赖顺序发布资源，同一端口始终只等一个回复。
  function ask(post: () => void, timeoutMs = FRAME_HANDSHAKE_MS): Promise<string> {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const cancel = () => finish(() => reject(new Error('预览已关闭')))
      const timeout = setTimeout(() => finish(() => reject(frameTimeoutError())), timeoutMs)
      function finish(settle: () => void) {
        clearTimeout(timeout)
        signal.removeEventListener('abort', cancel)
        port1.onmessage = null
        settle()
      }
      signal.addEventListener('abort', cancel, { once: true })
      port1.onmessage = ({ data }) => finish(() => resolve(data))
      try {
        post()
      } catch (error) {
        finish(() => reject(error))
      }
    })
  }
  const init =
    host === 'shell'
      ? mobileNativeChatVisualDocumentMessage(LOCAL_HTML_FRAME_DOCUMENT, title)
      : 'orca-local-html-port'
  const ready = await ask(() => target.postMessage(init, '*', [port2]))
  if (ready !== 'ready') {
    throw new Error(translate('browser.localHtml.notReady', 'The preview could not start.'))
  }
  return {
    createObjectURL: (blob: Blob) => ask(() => port1.postMessage({ blob })),
    revokeObjectURL: (revoke: string) => port1.postMessage({ revoke }),
    render: (html: string) => ask(() => port1.postMessage({ html }), FRAME_RENDER_MS)
  }
}
