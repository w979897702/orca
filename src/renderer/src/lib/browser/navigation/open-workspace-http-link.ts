import { useAppStore } from '@/store'
import { findMatchingWorkspaceBrowserPage } from './find-matching-workspace-browser-page'
import { setBrowserSessionReturnOrigin } from './browser-session-return-origin'

type Source = { worktreeId: string; sourceTabId?: string; work?: { id: string; label: string } }

export function openWorkspaceHttpLink(source: Source, url: string) {
  const { worktreeId, sourceTabId, work } = source
  const state = useAppStore.getState()
  const match = findMatchingWorkspaceBrowserPage(state, worktreeId, url)
  // 聊天未命中时继续按用户的链接设置路由，Work 资料默认在当前工作区打开。
  const pageId =
    match?.id ??
    (work ? state.createBrowserTab(worktreeId, url, { activate: true })?.activePageId : null)
  if (!pageId) {
    return false
  }
  setBrowserSessionReturnOrigin(state, worktreeId, pageId, sourceTabId, work)
  state.focusBrowserTabInWorktree(worktreeId, pageId)
  return true
}
