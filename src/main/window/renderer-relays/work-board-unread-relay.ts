import type { RendererRelayWindow, RendererReplySource } from './renderer-reply-source'
import type { WorkUnreadRequest, WorkUnreadReply } from '#shared/work-items/work-board-session'
import {
  rendererPublicationThrottle,
  type RendererPublicationThrottleTarget
} from '../visibility/renderer-publication-throttle'
import { requestRendererReply } from './renderer-reply-request'

function canThrottle(target: object): target is RendererPublicationThrottleTarget {
  return 'setBackgroundThrottling' in target && typeof target.setBackgroundThrottling === 'function'
}

export async function requestWorkBoardUnread(
  mainWindow: RendererRelayWindow,
  request: WorkUnreadRequest,
  replySource: RendererReplySource
) {
  const wc = mainWindow.webContents
  const release = canThrottle(wc) ? rendererPublicationThrottle.acquire(wc) : undefined
  try {
    const reply = await requestRendererReply<WorkUnreadReply>(mainWindow, {
      requestChannel: 'ui:workBoardUnread',
      replyChannel: 'ui:workBoardUnreadReply',
      replySource,
      payload: request,
      timeoutMs: 15_000,
      timeoutError: 'work_board_unread_timeout'
    })
    if ('error' in reply) {
      throw new Error(reply.error)
    }
    return reply.unreadIds
  } finally {
    release?.()
  }
}
