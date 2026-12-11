import { trackBoardUsage } from '@/components/work-board/work-board-rpc'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { localHtmlBrowserToken } from '../../../../shared/shell/opening/local-html-browser-url'
import { showFileLinkFolderUnavailableToast } from '@/components/native-chat/links/actions/native-chat-file-link-toasts'
import type { Translate } from '@/i18n/use-translate'
import type { LinkAction, LinkActionRequest } from './link-action-request'

type LinkTarget = Pick<LinkActionRequest, 'localHtmlBrowserUrl'>

export function useLocalHtmlBrowserActions(target: LinkTarget | null, t: Translate): LinkAction[] {
  const [resolved, setResolved] = useState<{ target: LinkTarget; path: string } | null>(null)
  useEffect(() => {
    const url = target?.localHtmlBrowserUrl
    if (!target || !url || !localHtmlBrowserToken(url)) {
      return
    }
    let active = true
    void window.api.shell.resolveLocalHtmlBrowserPath(url).then(
      (path) => {
        if (active && path) {
          setResolved({ target, path })
        }
      },
      () => {}
    )
    return () => {
      active = false
    }
  }, [target])
  if (!resolved || resolved.target !== target) {
    return []
  }
  const { path } = resolved
  return [
    {
      label: navigator.userAgent.includes('Mac')
        ? t(
            'auto.components.terminal.pane.TerminalLinkActionPopover.openInFinder',
            'Open in Finder'
          )
        : t('auto.components.terminal.pane.TerminalLinkActionPopover.openFolder', 'Open folder'),
      run: async () => {
        const result = await window.api.shell.openInFileManager(path, 'local').catch(() => null)
        if (result?.ok) {
          trackBoardUsage('finder')
        }
        if (!result?.ok) {
          showFileLinkFolderUnavailableToast(path)
        }
      }
    },
    {
      label: t(
        'auto.components.terminal.pane.TerminalLinkActionPopover.copyFilePath',
        'Copy file path'
      ),
      run: async () => {
        try {
          await window.api.ui.writeClipboardText(path)
          trackBoardUsage('path')
          toast.success(
            t(
              'auto.components.terminal.pane.TerminalLinkActionPopover.copiedFilePath',
              'Copied file path'
            )
          )
        } catch {
          toast.error(
            t(
              'auto.components.terminal.pane.TerminalLinkActionPopover.copyFilePathFailed',
              'Failed to copy file path'
            )
          )
        }
      }
    }
  ]
}
