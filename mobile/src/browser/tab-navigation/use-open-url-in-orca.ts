import { useMemo } from 'react'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type { MobileSessionController } from '../../session/use-mobile-session-controller'

/**
 * Opens a link as a browser tab in this workspace, or undefined where only the phone's browser fits.
 * A browser tab needs a connected host known to stream it in this workspace, so the sheet never
 * shows a choice that would refuse.
 */
export function useOpenUrlInOrca(
  controller: Pick<
    MobileSessionController,
    | 'client'
    | 'presentedConnState'
    | 'isFloatingWorkspaceRoute'
    | 'browserScreencastSupported'
    | 'browserHostSupport'
    | 'handleCreateBrowserRef'
    | 'showToast'
  >
): ((url: string) => void) | undefined {
  const { handleCreateBrowserRef, showToast } = controller
  const t = useMobileTranslation()
  const canOpen =
    controller.client !== null &&
    controller.presentedConnState === 'connected' &&
    (!controller.isFloatingWorkspaceRoute || controller.browserHostSupport.floatingWorkspace) &&
    controller.browserScreencastSupported === true
  return useMemo(() => {
    if (!canOpen) {
      return undefined
    }
    return (url: string) => {
      if (handleCreateBrowserRef.current) {
        void handleCreateBrowserRef.current(url)
      } else {
        showToast(
          t(
            'session.useContentCreateActions.browserUnavailable',
            'Browser page is not available yet.'
          ),
          1800
        )
      }
    }
  }, [canOpen, handleCreateBrowserRef, showToast, t])
}
