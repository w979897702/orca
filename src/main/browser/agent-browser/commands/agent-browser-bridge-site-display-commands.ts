import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { touchEmulationParams } from '../../cdp/input/guest-touch-emulation'
import { sendGuestCdpCommand } from '../../cdp/debugger/guest-cdp-command'
import type { BrowserPageZoomDirection } from '../../../../shared/browser/site-settings/browser-page-zoom'
import type {
  BrowserPageSiteDisplay,
  BrowserSiteColorScheme
} from '../../../../shared/browser/site-settings/browser-site-display'
import type { BrowserSiteDisplayController } from '../../site-settings/display/browser-site-display-controller'
import { captureRemoteCliBrowserRevocation } from '../../../runtime/desktop-browser-bridge/remote-cli-browser-scope'
import { AgentBrowserBridgeMouseCommands } from './agent-browser-bridge-mouse-commands'

const AgentBrowserDevice = lazyZodSchema(() =>
  z.object({
    width: z.number().positive(),
    height: z.number().positive(),
    deviceScaleFactor: z.number().positive()
  })
)

/** A hosted page's site zoom and color scheme, which its streamed pane reads and changes through the runtime. */
export abstract class AgentBrowserBridgeSiteDisplayCommands extends AgentBrowserBridgeMouseCommands {
  async setDevice(name: string, worktreeId?: string, browserPageId?: string): Promise<unknown> {
    return this.enqueueTargetedCommand(worktreeId, browserPageId, async (sessionName, target) => {
      const result = await this.execAgentBrowser(sessionName, ['set', 'device', name])
      const wc = this.requireTargetWebContents(target)
      // agent-browser sets only metrics and user agent; without touch the page still reports pointer: fine.
      const mobile =
        typeof result === 'object' &&
        result !== null &&
        'mobile' in result &&
        result.mobile === true
      await sendGuestCdpCommand(
        wc,
        'Emulation.setTouchEmulationEnabled',
        touchEmulationParams(mobile)
      )
      const device = AgentBrowserDevice.safeParse(result)
      if (device.success) {
        // Like `viewport`: a pane smaller than the device clips what the page draws and captures.
        this.browserManager.showAgentViewportInPane(target.webContentsId, {
          width: device.data.width,
          height: device.data.height,
          deviceScaleFactor: device.data.deviceScaleFactor,
          mobile
        })
      }
      return result
    })
  }

  zoom(
    direction: BrowserPageZoomDirection,
    worktreeId?: string,
    browserPageId?: string
  ): BrowserPageSiteDisplay | null {
    return this.runSiteDisplayCommand(worktreeId, browserPageId, (controller, guestId) =>
      controller.zoomPage(guestId, direction)
    )
  }

  siteDisplay(worktreeId?: string, browserPageId?: string): BrowserPageSiteDisplay | null {
    return this.runSiteDisplayCommand(worktreeId, browserPageId, (controller, guestId) =>
      controller.getPageDisplay(guestId)
    )
  }

  setSiteColorScheme(
    colorScheme: BrowserSiteColorScheme | null,
    worktreeId?: string,
    browserPageId?: string
  ): BrowserPageSiteDisplay | null {
    return this.runSiteDisplayCommand(worktreeId, browserPageId, (controller, guestId) =>
      controller.setColorScheme(guestId, colorScheme)
    )
  }

  setSiteFitWidth(
    fitWidth: boolean,
    worktreeId?: string,
    browserPageId?: string
  ): BrowserPageSiteDisplay | null {
    return this.runSiteDisplayCommand(worktreeId, browserPageId, (controller, guestId) =>
      controller.setFitWidth(guestId, fitWidth)
    )
  }

  // Not queued: how the page is shown is the person's view of it, not an action an agent's command waits on.
  private runSiteDisplayCommand(
    worktreeId: string | undefined,
    browserPageId: string | undefined,
    run: (
      controller: BrowserSiteDisplayController,
      guestId: number
    ) => BrowserPageSiteDisplay | null
  ): BrowserPageSiteDisplay | null {
    this.assertCommandAdmission()
    const assertNotRevoked = captureRemoteCliBrowserRevocation()
    const { webContentsId } = this.resolveCommandTarget(worktreeId, browserPageId)
    assertNotRevoked(webContentsId)
    const controller = this.browserManager.getSiteDisplayController()
    return controller ? run(controller, webContentsId) : null
  }
}
