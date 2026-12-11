import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Monitor } from 'lucide-react-native'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { MobileBrowserBottomBar } from '../pane-view/MobileBrowserBottomBar'
import { mobileBrowserPaneStylesSheet } from '../pane-view/mobile-browser-pane-styles'
import {
  connectLocalHtmlFrame,
  LOCAL_HTML_FRAME_DOCUMENT,
  LOCAL_HTML_FRAME_PATH,
  type LocalHtmlFrameHost
} from './mobile-local-html-frame'
import { loadMobileLocalHtml } from './mobile-local-html-loader'
import type { LocalHtmlRpcClient } from './mobile-loopback-resource'

import { trackMobileUsage } from '../../work-board/feature-usage'
type Props = {
  client: LocalHtmlRpcClient | null
  hostId: string
  url: string
  frameHost: LocalHtmlFrameHost
  bottomInset: number
  onFailed: () => void
  onSwitchToRemote: () => void
}

export function MobileLocalHtmlPane(props: Props) {
  const [revision, setRevision] = useState(0)
  return (
    <LocalHtmlVisit
      key={JSON.stringify([props.hostId, props.url, revision])}
      {...props}
      refresh={() => setRevision((n) => n + 1)}
    />
  )
}

function LocalHtmlVisit({
  client,
  hostId,
  url,
  frameHost,
  bottomInset,
  onFailed,
  onSwitchToRemote,
  refresh
}: Props & { refresh: () => void }) {
  const styles = useThemedStyles(mobileBrowserPaneStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [title, setTitle] = useState<string | null>(null)
  const defaultTitle = t('components.htmlPreview.title', 'HTML preview')
  const getFrameTitle = useEffectEvent(() => defaultTitle)
  useEffect(() => {
    const element = frameRef.current
    if (!client || !element) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | undefined
    const timeout = setTimeout(onFailed, 5000)
    async function load(rpc: LocalHtmlRpcClient, target: Window) {
      const frame = await connectLocalHtmlFrame(target, frameHost, getFrameTitle(), signal)
      const preview = await loadMobileLocalHtml(rpc, hostId, url, signal, frame)
      if (signal.aborted) {
        preview.revoke()
        return
      }
      release = preview.revoke
      await frame.render(preview.html)
      if (!signal.aborted) {
        trackMobileUsage(rpc, 'html')
        setTitle(preview.title)
      }
    }
    const start = () => {
      clearTimeout(timeout)
      if (element.contentWindow) {
        void load(client, element.contentWindow).catch(() => {
          if (!signal.aborted) {
            onFailed()
          }
        })
      }
    }
    // 每次交接都从可信引导页开始；框架已显示作者 HTML 时不能再给它新的端口。
    element.addEventListener('load', start, { once: true })
    if (frameHost === 'shell') {
      element.src = LOCAL_HTML_FRAME_PATH
    } else {
      element.srcdoc = LOCAL_HTML_FRAME_DOCUMENT
    }
    return () => {
      clearTimeout(timeout)
      element.removeEventListener('load', start)
      release?.()
      controller.abort()
    }
  }, [client, hostId, url, frameHost, onFailed])

  return (
    <View style={styles.root}>
      <View style={styles.viewport}>
        <iframe
          ref={frameRef}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          title={title || defaultTitle}
          style={FRAME_STYLE}
        />
        {title === null ? (
          <View pointerEvents="none" style={styles.overlay}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        ) : null}
      </View>
      <MobileBrowserBottomBar
        localPreview
        url={url}
        loading={title === null}
        bottomInset={bottomInset}
        reloadPage={refresh}
        menuGroups={[
          [
            {
              id: 'remoteBrowser',
              label: t('browser.pageMenu.remoteBrowser', 'Switch to remote browser'),
              icon: Monitor,
              onPress: onSwitchToRemote
            }
          ]
        ]}
      />
    </View>
  )
}

const FRAME_STYLE = {
  display: 'block',
  border: 0,
  width: '100%',
  height: '100%',
  backgroundColor: 'white'
} as const
