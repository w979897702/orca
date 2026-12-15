import type { AppState } from '@/store/types'

type BrowserState = Pick<
  AppState,
  'browserTabsByWorktree' | 'browserPagesByWorkspace' | 'unifiedTabsByWorktree'
>

function* openPages(state: BrowserState, worktreeId: string) {
  const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  for (const workspace of state.browserTabsByWorktree[worktreeId] ?? []) {
    if (!tabs.some((tab) => tab.contentType === 'browser' && tab.entityId === workspace.id)) {
      continue
    }
    for (const page of state.browserPagesByWorkspace[workspace.id] ?? []) {
      if (page.worktreeId === worktreeId && workspace.pageIds?.includes(page.id)) {
        yield page
      }
    }
  }
}

export function isWorkspaceBrowserPageOpen(
  state: BrowserState,
  worktreeId: string,
  pageId: string
) {
  for (const page of openPages(state, worktreeId)) {
    if (page.id === pageId) {
      return true
    }
  }
  return false
}

function webUrl(rawUrl: string) {
  if (!URL.canParse(rawUrl)) {
    return
  }
  const url = new URL(rawUrl)
  return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
    ? url
    : undefined
}

export function findMatchingWorkspaceBrowserPage(
  state: BrowserState,
  worktreeId: string,
  rawUrl: string
) {
  const target = webUrl(rawUrl)
  if (!target) {
    return
  }
  let fallback
  for (const page of openPages(state, worktreeId)) {
    const url = webUrl(page.url)
    if (url?.origin !== target.origin || url.pathname !== target.pathname) {
      continue
    }
    if (url.search === target.search) {
      return page
    }
    fallback ??= page
  }
  return fallback
}
