import { MobileChatAttachmentRoute } from './attachments/MobileChatAttachmentRoute'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import type { MobileFilePreviewRouteState } from './preview/mobile-file-preview-route'
import { previewSourceFromRoute, sourceKeyForPreview } from './preview/mobile-file-preview-source'
import { MobileFilePreviewDocument } from './MobileFilePreviewDocument'

type Props = {
  route: MobileFilePreviewRouteState
}

export const MobileFilePreviewScreen = ({ route }: Props) =>
  route.ok && route.params.source === 'chatAttachment' ? (
    <MobileChatAttachmentRoute key={JSON.stringify(route.params)} params={route.params} />
  ) : (
    <WorkspaceFilePreviewScreen route={route} />
  )

function WorkspaceFilePreviewScreen({ route }: Props) {
  const executionHost = useWorkspaceExecutionHost()
  const documentKey = JSON.stringify(
    route.ok
      ? [
          route.params.hostId,
          executionHost,
          sourceKeyForPreview(previewSourceFromRoute(route.params))
        ]
      : ['invalid', route.message]
  )
  return <MobileFilePreviewDocument key={documentKey} route={route} routeKey={documentKey} />
}
