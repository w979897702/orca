import { useState } from 'react'
import { isLoopbackHttpUrl } from '../../../../src/shared/workspace/ports/localhost-worktree-labels'
import { Copy, ExternalLink, Globe } from 'lucide-react-native'
import { ActionSheetModal, type ActionSheetAction } from '../../components/sheets/ActionSheetModal'
import { openExternalLink } from '../../platform/external-links/external-link'
import { useClipboardWriter } from '../../platform/clipboard/clipboard'
import { triggerError } from '../../platform/haptics/haptics'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'

// Choices for a tapped web link: Orca's browser on the host, the phone's browser, or the clipboard.
export function MobileLinkActionSheet(props: {
  url: string
  // Called once the sheet has slid away; the URL stays on screen until then.
  onClose: () => void
  // Absent where an Orca browser tab cannot open (a host without streaming, or an older one in the Floating Workspace).
  openInOrca?: (url: string) => void
}): React.JSX.Element {
  const { url, onClose, openInOrca } = props
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const [visible, setVisible] = useState(true)
  const [copied, setCopied] = useState(false)
  const actions: ActionSheetAction[] = []
  const local = isLoopbackHttpUrl(url)
  if (openInOrca) {
    actions.push({
      id: 'openInOrca',
      label: t('session.linkActionSheet.openInOrca', 'Open in Orca browser'),
      icon: Globe,
      closeBeforePress: true,
      onPress: () => openInOrca(url)
    })
  }
  if (!local) {
    actions.push({
      id: 'openInBrowser',
      label: t('session.linkActionSheet.openInBrowser', 'Open in system browser'),
      icon: ExternalLink,
      closeBeforePress: true,
      onPress: () => openExternalLink(url)
    })
  }
  actions.push({
    id: 'copyLink',
    label: copied
      ? t('common.copied', 'Copied')
      : t('session.linkActionSheet.copyLink', 'Copy link'),
    icon: Copy,
    onPress: () => {
      void clipboard.writeText(url).then(
        () => setCopied(true),
        () => triggerError()
      )
    }
  })
  return (
    <ActionSheetModal
      visible={visible}
      title={url}
      message={
        local && !openInOrca
          ? t('browser.localHtml.wait', 'Reconnect to the host to open this local page in Orca.')
          : undefined
      }
      actions={actions}
      onClose={() => setVisible(false)}
      onAfterClose={onClose}
    />
  )
}
