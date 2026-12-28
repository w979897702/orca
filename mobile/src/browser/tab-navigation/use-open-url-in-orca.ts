import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import type { MobileSessionGroups } from '../../session/mobile-session-groups'
import { useMemo } from 'react'

export type OpenUrlInOrca = (url: string, onBusy?: (ready: Promise<boolean>) => void) => void

export type OpenUrlInOrcaController = Pick<
  MobileSessionGroups,
  'route' | 'connection' | 'selection' | 'hostFeatures' | 'presentation' | 'feedback'
>

/**
 * Opens a link as a browser tab in this workspace, or undefined where only the phone's browser fits.
 * A browser tab needs a connected host known to stream it in this workspace, so the sheet never
 * shows a choice that would refuse. `tappedLink`: Back from the tab returns to where it was tapped.
 */
export function useOpenUrlInOrca(
  controller: OpenUrlInOrcaController,
  tappedLink = false
): OpenUrlInOrca | undefined {
  const { handleCreateBrowserRef } = controller.selection
  const { showToast } = controller.feedback
  const t = useMobileTranslation()
  const canOpen =
    controller.connection.client !== null &&
    controller.presentation.presentedConnState === 'connected' &&
    (!controller.route.isFloatingWorkspaceRoute ||
      controller.hostFeatures.browserHostSupport.floatingWorkspace) &&
    controller.hostFeatures.browserScreencastSupported === true
  return useMemo<OpenUrlInOrca | undefined>(
    () =>
      canOpen
        ? (url, onBusy) => {
            if (handleCreateBrowserRef.current) {
              void handleCreateBrowserRef.current(url, onBusy, tappedLink)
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
        : undefined,
    [canOpen, handleCreateBrowserRef, tappedLink, showToast, t]
  )
}
