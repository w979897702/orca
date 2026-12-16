import type { IpcMainInvokeEvent } from 'electron'
import type { ChatWarmup } from '../../shared/native-chat/chat-warmup'
import { workspaceIdentityOf } from '../../shared/window-ownership/window-claims'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { ownerOfWorkspaceTab } from '../runtime/window-ownership/window-ownership-reader'
import { windowOfSender, isFullTrustWindowSender } from '../window/app-window-registry'
import { abortWhenRendererGone } from './renderer-requests/renderer-lifetime-abort'

export function warmupIntent({ sender }: IpcMainInvokeEvent, intent: ChatWarmup): void {
  const host = getStructuredAgentSessionHost()
  const entry = windowOfSender(sender)
  if (
    !host ||
    !entry ||
    !isFullTrustWindowSender(sender) ||
    !intent ||
    ![intent.sessionId, intent.tabId, intent.workspaceId, intent.token, intent.epoch].every(
      (v) => typeof v === 'string' && v.length > 0 && v.length < 1024
    )
  ) {
    return
  }
  const valid = () =>
    !sender.isDestroyed() &&
    sender.isFocused() &&
    !entry.window.isDestroyed() &&
    entry.window.isFocused() &&
    ownerOfWorkspaceTab(workspaceIdentityOf('local', intent.workspaceId), intent.tabId) ===
      entry.windowKey
  const cancel = () => host.warmups.cancel(intent.token)
  if (intent.cancel) {
    cancel()
    return
  }
  if (!Number.isFinite(intent.at) || !valid()) {
    return
  }
  const lifetime = abortWhenRendererGone(sender)
  entry.window.once('blur', cancel)
  lifetime.signal.addEventListener('abort', cancel, { once: true })
  host.warmups.request(
    intent,
    () => !lifetime.signal.aborted && valid(),
    () => {
      entry.window.off('blur', cancel)
      lifetime.signal.removeEventListener('abort', cancel)
      lifetime.dispose()
    }
  )
}
