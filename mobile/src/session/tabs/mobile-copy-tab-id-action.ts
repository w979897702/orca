import { Copy } from 'lucide-react-native'
import type { ActionSheetAction } from '../../components/sheets/ActionSheetModal'
import type { Translate } from '../../i18n/mobile-i18n'
import type { ClipboardWriter } from '../../platform/clipboard/clipboard'
import { triggerError, triggerSuccess } from '../../platform/haptics/haptics'

export function getMobileCopyTabIdActions({
  tabId,
  onDismiss,
  clipboard,
  showToast,
  t
}: {
  tabId: string | undefined
  onDismiss: () => void
  clipboard: ClipboardWriter
  showToast: (message: string, duration?: number) => void
  t: Translate
}): ActionSheetAction[] {
  if (!tabId?.trim()) {
    return []
  }
  return [
    {
      id: 'copyTabId',
      label: t('session.tabMenu.copyTabId', 'Copy Tab ID'),
      icon: Copy,
      onPress: async () => {
        onDismiss()
        try {
          await clipboard.writeText(`orcaTabId: ${tabId}`)
        } catch {
          triggerError()
          showToast(t('session.tabMenu.copyTabIdFailed', 'Could not copy tab ID'), 1500)
          return
        }
        triggerSuccess()
        showToast(t('session.tabMenu.tabIdCopied', 'Tab ID copied'))
      }
    }
  ]
}
