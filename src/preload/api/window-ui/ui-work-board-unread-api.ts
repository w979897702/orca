import { ipcRenderer } from 'electron'
import type {
  WorkUnreadRequest,
  WorkUnreadReply
} from '../../../shared/work-items/work-board-session'

export type WorkBoardUnreadUiApi = {
  onWorkBoardUnread: (
    callback: (request: WorkUnreadRequest & { requestId: string }) => void
  ) => () => void
  replyWorkBoardUnread: (reply: WorkUnreadReply) => void
}

export const workBoardUnreadUiApi: WorkBoardUnreadUiApi = {
  onWorkBoardUnread: (callback: (request: WorkUnreadRequest & { requestId: string }) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      request: WorkUnreadRequest & { requestId: string }
    ) => callback(request)
    ipcRenderer.on('ui:workBoardUnread', listener)
    return () => ipcRenderer.removeListener('ui:workBoardUnread', listener)
  },
  replyWorkBoardUnread: (reply: WorkUnreadReply) =>
    ipcRenderer.send('ui:workBoardUnreadReply', reply)
}
