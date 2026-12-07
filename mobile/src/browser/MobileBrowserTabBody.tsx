import { useCallback, useState, type ComponentProps } from 'react'
import { isLoopbackHttpUrl } from '../../../src/shared/workspace/ports/localhost-worktree-labels'
import { MobileBrowserPane } from './MobileBrowserPane'
import { MobileLocalHtmlPane } from './local-html/MobileLocalHtmlPane'
import type { LocalHtmlFrameHost } from './local-html/mobile-local-html-frame'
import { useLocalHtmlFrameHost } from './local-html/use-local-html-frame-host'
import { MobileBrowserClientHostState } from './pane-view/MobileBrowserClientHostState'

type Props = Omit<ComponentProps<typeof MobileBrowserPane>, 'onSwitchToLocalPreview'> & {
  hostScope?: string
}
const manualRemoteTabs = new Set<string>()

export function MobileBrowserTabBody(props: Props) {
  const { clientHost, url } = props.tab
  const frameHost = useLocalHtmlFrameHost()
  if (clientHost) {
    return (
      <MobileBrowserClientHostState
        clientHost={clientHost}
        url={url}
        onToast={props.onToast}
        bottomInset={props.bottomInset}
      />
    )
  }
  if (
    frameHost &&
    props.hostScope &&
    !props.bare &&
    isLoopbackHttpUrl(url) &&
    /\.html?$/i.test(new URL(url).pathname)
  ) {
    const pageKey = JSON.stringify([
      props.hostScope,
      props.worktreeId,
      props.tab.browserPageId ?? props.tab.id
    ])
    return (
      <LocalHtmlTab
        key={pageKey}
        {...props}
        pageKey={pageKey}
        hostScope={props.hostScope}
        frameHost={frameHost}
      />
    )
  }
  return <MobileBrowserPane {...props} />
}

function LocalHtmlTab({
  pageKey,
  hostScope,
  frameHost,
  ...props
}: Props & { pageKey: string; hostScope: string; frameHost: LocalHtmlFrameHost }) {
  const [remote, setRemote] = useState(() => manualRemoteTabs.has(pageKey))
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const url = props.tab.url
  const onFailed = useCallback(() => setFailedUrl(url), [url])
  if (remote || failedUrl === url) {
    return (
      <MobileBrowserPane
        {...props}
        onSwitchToLocalPreview={() => {
          manualRemoteTabs.delete(pageKey)
          setRemote(false)
          setFailedUrl(null)
        }}
      />
    )
  }
  return (
    <MobileLocalHtmlPane
      client={props.client}
      hostId={hostScope}
      frameHost={frameHost}
      url={url}
      bottomInset={props.bottomInset}
      onFailed={onFailed}
      onSwitchToRemote={() => {
        manualRemoteTabs.add(pageKey)
        setRemote(true)
      }}
    />
  )
}
