import {
  SEAM_BROWSER_TAB_FIELDS,
  SEAM_TAB_MAP_FIELDS
} from '@/store/workspace-layout/seam-record-fields'
import { toast } from 'sonner'
import { displayedBoardWorkspace } from '@/lib/workspace/activation/work-board-host'
import {
  worktreeGitCopyHostId,
  useWorktreeGitCopyHostId
} from '@/lib/workspace/ownership/worktree-git-copy'
import { isWorkspaceOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import type { WorkLocation } from '@/work-first/work-tab-memory'
import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import type { AppState } from '@/store/types'
import { isWorkspaceBrowserPageOpen } from './find-matching-workspace-browser-page'

type WorkBoardContext = {
  location?: WorkLocation
  selectedId?: string
  versionFilter: string | null
  decisionsOnly: boolean
  history: boolean
  query: string
}

type BrowserSessionReturnOrigin = {
  key: string
  sourceHost: WorkLocation['host']
  targetWorktreeId: string
  targetBrowserPageId: string
  sourceView: AppState['activeView']
  sourceWorktreeId: string
  sourceTabId: string | null
  sourceGroupId: string | null
  sourceLabel: string
  workBoardContext?: WorkBoardContext
}

type Board = { current: WorkBoardContext; restore: (context: WorkBoardContext) => void }
let board: Board | undefined

export function registerBrowserWorkBoardContext(value: Board) {
  board = value
  return () => {
    if (board === value) {
      board = undefined
    }
  }
}

const origins = new Map<string, BrowserSessionReturnOrigin>()
let stopWatching: (() => void) | undefined
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBrowserSessionReturnOrigin(worktreeId: string, pageId: string) {
  const host = useWorktreeGitCopyHostId(worktreeId)
  return useSyncExternalStore(subscribe, () =>
    origins.get(JSON.stringify([host, worktreeId, pageId]))
  )
}

export function clearBrowserSessionReturnOrigin(origin: BrowserSessionReturnOrigin) {
  origins.delete(origin.key)
  if (!origins.size) {
    stopWatching?.()
    stopWatching = undefined
  }
  listeners.forEach((notify) => notify())
}

function withoutUrl(text: string) {
  return text.replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, '$1')
}

export function setBrowserSessionReturnOrigin(
  state: AppState,
  worktreeId: string,
  pageId: string,
  sourceTabId?: string,
  work?: { id: string; label: string }
) {
  const sourceWorktreeId =
    displayedBoardWorkspace(state) ??
    state.activeWorkspaceKey ??
    state.activeWorktreeId ??
    worktreeId
  const sourceHost = worktreeGitCopyHostId(state, sourceWorktreeId)
  const key = JSON.stringify([worktreeGitCopyHostId(state, worktreeId), worktreeId, pageId])
  const source =
    state.unifiedTabsByWorktree[sourceWorktreeId]?.find(
      (tab) => tab.id === sourceTabId || tab.entityId === sourceTabId
    ) ?? selectActiveTabForWorktree(state, sourceWorktreeId)
  const context = state.activeView === 'work-board' ? board?.current : undefined
  origins.delete(key)
  const workId = work?.id ?? context?.selectedId
  origins.set(key, {
    key,
    sourceHost,
    targetWorktreeId: worktreeId,
    targetBrowserPageId: pageId,
    sourceView: state.activeView,
    sourceWorktreeId,
    sourceTabId: source?.id ?? null,
    sourceGroupId: source?.groupId ?? null,
    sourceLabel:
      withoutUrl(work?.label || source?.customLabel || source?.label || '') ||
      translate('agentPicker.surfaceChat', 'Chat'),
    workBoardContext: context && {
      ...context,
      selectedId: workId,
      location: workId
        ? {
            workId,
            worktreeId: sourceWorktreeId,
            host: sourceHost,
            tabId: source?.id,
            groupId: source?.groupId
          }
        : undefined,
      query: withoutUrl(context.query)
    }
  })
  if (origins.size > 32) {
    origins.delete(origins.keys().next().value!)
  }
  stopWatching ??= useAppStore.subscribeKeys(
    [...SEAM_BROWSER_TAB_FIELDS, 'browserPagesByWorkspace', SEAM_TAB_MAP_FIELDS[1]],
    (next) => {
      for (const origin of origins.values()) {
        if (
          !isWorkspaceBrowserPageOpen(next, origin.targetWorktreeId, origin.targetBrowserPageId)
        ) {
          clearBrowserSessionReturnOrigin(origin)
        }
      }
    }
  )
  listeners.forEach((notify) => notify())
}

export function returnToBrowserSource(origin: BrowserSessionReturnOrigin) {
  if (origins.get(origin.key) !== origin) {
    return
  }
  const { sourceView, sourceWorktreeId, sourceHost, sourceTabId, workBoardContext } = origin
  clearBrowserSessionReturnOrigin(origin)
  const state = useAppStore.getState()
  if (workBoardContext && board) {
    board.restore(workBoardContext)
    if (state.activeView !== sourceView) {
      state.setActiveView(sourceView)
    }
    return
  }
  if (
    !sourceHost ||
    !isWorkspaceOwnedByThisWindow(sourceWorktreeId, sourceHost) ||
    sourceHost !== worktreeGitCopyHostId(state, sourceWorktreeId) ||
    !state.setActiveWorktree(sourceWorktreeId, sourceHost)
  ) {
    toast.info(translate('workFirst.unavailable', 'Workspace unavailable in this window'))
    return
  }
  if (state.activeView !== sourceView) {
    state.setActiveView(sourceView)
  }
  const tab = state.unifiedTabsByWorktree[sourceWorktreeId]?.find((item) => item.id === sourceTabId)
  if (tab) {
    state.focusGroup(sourceWorktreeId, tab.groupId)
    state.activateTab(tab.id, { worktreeId: sourceWorktreeId, preservePreview: true })
  } else if (sourceTabId) {
    toast.info(
      translate('workFirst.tabClosed', 'The original tab has closed. Returning to the task.')
    )
  }
}
