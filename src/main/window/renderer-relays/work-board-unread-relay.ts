import type { BrowserWindow } from 'electron'
import type {
  WorkUnreadRequest,
  WorkUnreadReply
} from '../../../shared/work-items/work-board-session'
import { rendererPublicationThrottle } from '../visibility/renderer-publication-throttle'
import { requestRendererReply } from './renderer-reply-request'

export async function requestWorkBoardUnread(
  mainWindow: BrowserWindow,
  request: WorkUnreadRequest
) {
  const release = rendererPublicationThrottle.acquire(mainWindow.webContents)
  try {
    const reply = await requestRendererReply<WorkUnreadReply>(mainWindow, {
      requestChannel: 'ui:workBoardUnread',
      replyChannel: 'ui:workBoardUnreadReply',
      payload: request,
      timeoutMs: 15_000,
      timeoutError: 'work_board_unread_timeout'
    })
    if ('error' in reply) {
      throw new Error(reply.error)
    }
    return reply.unreadIds
  } finally {
    release()
  }
}
