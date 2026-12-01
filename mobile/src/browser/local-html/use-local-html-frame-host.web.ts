import { BRIDGE_LOCAL_HTML_FRAME_GRANT } from '../../mobile-web-shell/bridge/protocol/bridge-frame-fields'
import { usePageBridgeClientIfPresent } from '../../transport/connection/client-context.web'
import type { LocalHtmlFrameHost } from './mobile-local-html-frame'

export function useLocalHtmlFrameHost(): LocalHtmlFrameHost | null {
  const client = usePageBridgeClientIfPresent()
  if (!client) {
    return 'srcdoc'
  }
  return client.getShellSession()?.grants.native.includes(BRIDGE_LOCAL_HTML_FRAME_GRANT)
    ? 'shell'
    : null
}
