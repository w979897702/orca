import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { View } from 'react-native'
import { Monitor } from 'lucide-react-native'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { describeLoadError } from '../../components/feedback/load-error-description'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { EmptyState } from '../../ui/components/EmptyState'
import { ProgressBar } from '../../ui/components/ProgressBar'
import { Alert02Icon } from '../../ui/icons/icon-set'
import { trackMobileUsage } from '../../work-board/feature-usage'
import { MobileBrowserBottomBar } from '../pane-view/MobileBrowserBottomBar'
import { mobileBrowserPaneStylesSheet } from '../pane-view/mobile-browser-pane-styles'
import {
  connectLocalHtmlFrame,
  FRAME_HANDSHAKE_MS,
  frameTimeoutError,
  LOCAL_HTML_FRAME_DOCUMENT,
  LOCAL_HTML_FRAME_PATH,
  type LocalHtmlFrameHost
} from './mobile-local-html-frame'
import { loadMobileLocalHtml } from './mobile-local-html-loader'
import type { LocalHtmlProgress, LocalHtmlRpcClient } from './mobile-loopback-resource'

type Props = {
  client: RpcClient | null
  hostId: string
  url: string
  frameHost: LocalHtmlFrameHost
  bottomInset: number
  onSwitchToRemote: () => void
}

export function MobileLocalHtmlPane(props: Props) {
  const [revision, setRevision] = useState(0)
  return (
    <LocalHtmlVisit
      key={JSON.stringify([props.hostId, props.url, props.frameHost, revision])}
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
  onSwitchToRemote,
  refresh
}: Props & { refresh: () => void }) {
  const styles = useThemedStyles(mobileBrowserPaneStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [progress, setProgress] = useState<LocalHtmlProgress | null>(null)
  const [failure, setFailure] = useState<Error | null>(null)
  const defaultTitle = t('components.htmlPreview.title', 'HTML preview')
  const getFrameTitle = useEffectEvent(() => defaultTitle)
  const currentClient = useEffectEvent(() => client)
  useEffect(() => {
    const element = frameRef.current
    if (!element) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | undefined
    function fail(error: unknown) {
      if (!signal.aborted) {
        release?.()
        release = undefined
        element?.removeEventListener('load', start)
        controller.abort()
        setFailure(error instanceof Error ? error : new Error(String(error)))
      }
    }
    const timeout = setTimeout(() => fail(frameTimeoutError()), FRAME_HANDSHAKE_MS)
    async function load(target: Window) {
      const frame = await connectLocalHtmlFrame(target, frameHost, getFrameTitle(), signal)
      // 同一主机重连可能替换客户端，保留本次访问的框架和已下载分块。
      const rpc: LocalHtmlRpcClient = {
        sendRequest(method, params, options) {
          const active = currentClient()
          return active
            ? active.sendRequest(method, params, options)
            : Promise.reject(new Error('Not connected'))
        }
      }
      const preview = await loadMobileLocalHtml(rpc, hostId, url, signal, frame, setProgress)
      if (signal.aborted) {
        preview.revoke()
        return
      }
      release = preview.revoke
      await frame.render(preview.html)
      if (!signal.aborted) {
        trackMobileUsage(currentClient(), 'html')
        setTitle(preview.title)
      }
    }
    const start = () => {
      clearTimeout(timeout)
      if (!element.contentWindow) {
        fail(frameTimeoutError())
      } else {
        void load(element.contentWindow).catch(fail)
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
  }, [hostId, url, frameHost])

  return (
    <View style={styles.root}>
      <View style={styles.viewport}>
        {failure ? (
          <EmptyState
            icon={Alert02Icon}
            title={t('browser.localHtml.failed', 'Could not open the local page')}
            message={describeLoadError(failure, t).message}
            action={{ label: t('common.retry', 'Retry'), onPress: refresh }}
            link={{
              label: t('browser.localHtml.remote', 'Use desktop view'),
              onPress: onSwitchToRemote
            }}
          />
        ) : (
          <iframe
            ref={frameRef}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            title={title || defaultTitle}
            style={FRAME_STYLE}
          />
        )}
        {title === null && !failure ? (
          <View style={[styles.overlay, { backgroundColor: colors.chatCanvas }]}>
            <LocalHtmlLoading progress={progress} client={client} />
          </View>
        ) : null}
      </View>
      <MobileBrowserBottomBar
        localPreview
        url={url}
        loading={title === null && !failure && !progress?.totalBytes}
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

function LocalHtmlLoading({
  progress,
  client
}: {
  progress: LocalHtmlProgress | null
  client: RpcClient | null
}) {
  const t = useMobileTranslation()
  const subscribe = useCallback(
    (notify: () => void) => client?.onStateChange(notify) ?? (() => {}),
    [client]
  )
  const connected = useSyncExternalStore(subscribe, () => client?.getState() === 'connected')
  const received = progress?.receivedBytes ?? 0
  const total = progress?.totalBytes
  const retrying = !connected || (progress && progress.state !== 'downloading')
  const label = retrying
    ? received
      ? t('browser.localHtml.resuming', 'Resuming download…')
      : t('browser.localHtml.reconnecting', 'Reconnecting to the host…')
    : total && received === total
      ? t('browser.localHtml.rendering', 'Preparing the preview…')
      : t('browser.localHtml.loading', 'Loading local page…')
  if (!total) {
    return (
      <MobileStateView
        loading
        title={label}
        message={
          received
            ? t('files.filePreviewResponse.megabytes', '{{size}} MB', { size: megabytes(received) })
            : null
        }
      />
    )
  }
  return (
    <View style={{ width: '100%' }}>
      <ProgressBar
        label={label}
        count={t('webShell.downloadProgress.megabytes', '{{received}} of {{total}} MB', {
          received: megabytes(received),
          total: megabytes(total)
        })}
        progress={received / total}
      />
    </View>
  )
}

function megabytes(bytes: number) {
  return (bytes / 1_000_000).toFixed(1)
}

const FRAME_STYLE = {
  display: 'block',
  border: 0,
  width: '100%',
  height: '100%',
  backgroundColor: 'white'
} as const
