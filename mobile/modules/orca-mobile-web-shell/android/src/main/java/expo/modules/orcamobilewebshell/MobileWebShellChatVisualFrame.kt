package expo.modules.orcamobilewebshell

/** 聊天图表和本地 HTML 共用隔离框架，只有本地预览允许媒体。 */
internal const val MOBILE_WEB_SHELL_CHAT_VISUAL_FRAME_PATH = "/chat-visual-frame"
internal const val MOBILE_WEB_SHELL_LOCAL_HTML_FRAME_PATH = "/local-html-preview-frame"

internal fun isMobileWebShellPreviewFrame(path: String) =
  path == MOBILE_WEB_SHELL_CHAT_VISUAL_FRAME_PATH || path == MOBILE_WEB_SHELL_LOCAL_HTML_FRAME_PATH

/** NATIVE_CHAT_VISUAL_HOST_CSP without the CDN origins, so visuals load nothing remote (WebRTC is outside
 * CSP, as on desktop), behind an opaque-origin sandbox that keeps the page's origin, storage and bridge out. */
internal fun mobileWebShellPreviewFrameCsp(path: String) = listOf(
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' data: blob:",
  "style-src 'unsafe-inline' data: blob:",
  "font-src data: blob:",
  "img-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  if (path == MOBILE_WEB_SHELL_LOCAL_HTML_FRAME_PATH) "media-src data: blob:" else "media-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri about:"
).joinToString("; ")

internal val MOBILE_WEB_SHELL_CHAT_VISUAL_FRAME_DOCUMENT = """
  <!doctype html>
  <html>
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;border:0;width:100%;height:100%;background:transparent}</style>
  </head>
  <body>
  <script>
  (function () {
  'use strict'
  var host = window.parent
  var frame = null
  window.addEventListener('message', function (event) {
    if (event.source !== host) return
    if (frame) {
      if (frame.contentWindow) frame.contentWindow.postMessage(event.data, '*')
      return
    }
    var data = event.data
    if (!data || data.type !== 'orca-visual-document' || typeof data.html !== 'string') return
    frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'")
    if (typeof data.title === 'string') frame.setAttribute('title', data.title)
    var port = event.ports[0]
    if (port) frame.addEventListener('load', function () {
      frame.contentWindow.postMessage('orca-local-html-port', '*', [port])
    }, { once: true })
    frame.srcdoc = data.html
    document.body.appendChild(frame)
  })
  })()
  </script>
  </body>
  </html>
""".trimIndent().toByteArray(Charsets.UTF_8)
