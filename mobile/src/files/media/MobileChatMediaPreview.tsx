import { useEffect, useState } from 'react'
import { MobileLoadErrorState, MobileStateView } from '../../components/feedback/MobileStateView'
import { translate } from '../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { MobileImageViewerActions } from '../../session/native-chat/visual/MobileImageViewerActions'
import { svgMarkupDataUri } from '../../../../src/shared/file-preview/svg-document'
import { loadChatMediaPreview } from './load-chat-media-preview'
import { useWorkspaceExecutionHost } from '../../navigation/workspace-execution-host'
import type { MobileFilePreviewResult } from '../preview/mobile-file-preview-response'
import type { MobileFilePreviewRouteParams } from '../preview/mobile-file-preview-route'
import { previewSourceFromRoute } from '../preview/mobile-file-preview-source'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { MobileMediaViewer } from './presentation/MobileImageViewer'
import { MobileFileMediaPreview } from './MobileFileMediaPreview'

export function MobileChatMediaPreview({
  params,
  client,
  onClose
}: {
  params: MobileFilePreviewRouteParams
  client: MobileFilePreviewRpcSender | null
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const executionHost = useWorkspaceExecutionHost()
  const [result, setResult] = useState<MobileFilePreviewResult | null>(null)
  const [readingFile, setReadingFile] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const source = previewSourceFromRoute(params)
    let current = true
    setReadingFile(false)
    setResult(null)
    if (client && source) {
      void loadChatMediaPreview(
        client,
        source,
        params.hostId,
        executionHost,
        () => current,
        () => {
          if (current) {
            setReadingFile(true)
          }
        }
      ).then(
        (preview) => {
          if (current) {
            setResult(preview)
          }
        },
        (error) => {
          if (current) {
            setResult({
              status: 'error',
              reconnect: false,
              message:
                error instanceof Error
                  ? error.message
                  : translate('files.filePreviewScreen.loadFailed', 'Unable to load preview')
            })
          }
        }
      )
    }
    return () => {
      current = false
    }
  }, [client, params, executionHost, attempt])
  const label = params.name ?? params.relativePath ?? params.absolutePath ?? ''
  if (result?.status === 'ready') {
    if (result.kind === 'image' || (result.kind === 'svg' && !result.truncated)) {
      return (
        <MobileMediaViewer
          uri={result.kind === 'image' ? result.dataUri : svgMarkupDataUri(result.content)}
          label={label}
          actions={result.kind === 'image' ? MobileImageViewerActions : undefined}
          onClose={onClose}
        />
      )
    }
    if (result.kind === 'media') {
      return (
        <MobileMediaViewer onClose={onClose}>
          <MobileFileMediaPreview client={client} media={result.media} title={label} />
        </MobileMediaViewer>
      )
    }
  }
  return (
    <MobileMediaViewer onClose={onClose}>
      {result ? (
        <MobileLoadErrorState
          error={
            'message' in result
              ? result.message
              : t('files.filePreviewScreen.loadFailed', 'Unable to load preview')
          }
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : readingFile || !client ? (
        <MobileStateView
          loading
          title={
            client
              ? t('files.fileMediaPreview.loading', 'Loading media...')
              : t('common.waitingForHost', 'Waiting for host…')
          }
        />
      ) : null}
    </MobileMediaViewer>
  )
}
