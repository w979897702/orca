import {
  selectFolderWorkspaces,
  selectWorktreesByRepo,
  selectDetectedWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useAppStore } from '@/store'
import type { WorkUnreadRequest } from '../../../../shared/work-items/work-board-session'
import { hasWorkUnread, readWorkUnread } from './work-board-unread'

export async function handleWorkUnread(request: WorkUnreadRequest): Promise<string[]> {
  if (!useAppStore.getState().persistedUIReady) {
    throw new Error('work_board_unread_not_ready')
  }
  if (request.kind === 'read') {
    readWorkUnread(request.item)
    return []
  }
  const { items, after } = request
  const snapshot = () => {
    const state = useAppStore.getState()
    return items.filter((item) => hasWorkUnread(state, item)).map((item) => item.id)
  }
  const changed = (ids: string[]) =>
    !after || ids.length !== after.length || ids.some((id, i) => id !== after[i])
  const initial = snapshot()
  if (changed(initial)) {
    return initial
  }
  // 仅在任务中心可见时等待变化；合并同一批状态更新，断线后订阅也会到期。
  return new Promise((resolve) => {
    let scheduled: ReturnType<typeof setTimeout> | undefined
    const finish = (ids: string[]) => {
      unsubscribe()
      clearTimeout(scheduled)
      clearTimeout(deadline)
      resolve(ids)
    }
    const unsubscribe = useAppStore.subscribe((next, prev) => {
      if (
        next.unreadAgentCompletionPanes === prev.unreadAgentCompletionPanes &&
        next.manuallyUnreadTurnsByPaneKey === prev.manuallyUnreadTurnsByPaneKey &&
        next.unreadTerminalTabs === prev.unreadTerminalTabs &&
        next.workspacesMarkedUnreadByUser === prev.workspacesMarkedUnreadByUser &&
        next.tabsByWorktree === prev.tabsByWorktree &&
        next.unifiedTabsByWorktree === prev.unifiedTabsByWorktree &&
        selectWorktreesByRepo(next) === selectWorktreesByRepo(prev) &&
        selectDetectedWorktreesByRepo(next) === selectDetectedWorktreesByRepo(prev) &&
        selectFolderWorkspaces(next) === selectFolderWorkspaces(prev)
      ) {
        return
      }
      scheduled ??= setTimeout(() => {
        scheduled = undefined
        const ids = snapshot()
        if (changed(ids)) {
          finish(ids)
        }
      }, 120)
    })
    const deadline = setTimeout(() => finish(snapshot()), 8000)
  })
}
