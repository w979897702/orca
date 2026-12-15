import {
  SEAM_BROWSER_TAB_FIELDS,
  SEAM_TAB_MAP_FIELDS
} from '@/store/workspace-layout/seam-record-fields'
import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import type { AppState } from '@/store/types'
import { isWorkspaceBrowserPageOpen } from './find-matching-workspace-browser-page'

type WorkBoardContext = {
  selectedId?: string
  versionFilter: string | null
  decisionsOnly: boolean
  history: boolean
  query: string
}

type BrowserSessionReturnOrigin = {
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

let origin: BrowserSessionReturnOrigin | undefined
let stopWatching: (() => void) | undefined
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBrowserSessionReturnOrigin(worktreeId: string, pageId: string) {
  return useSyncExternalStore(subscribe, () =>
    origin?.targetWorktreeId === worktreeId && origin.targetBrowserPageId === pageId
      ? origin
      : undefined
  )
}

export function clearBrowserSessionReturnOrigin() {
  stopWatching?.()
  stopWatching = undefined
  origin = undefined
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
  const source =
    state.unifiedTabsByWorktree[worktreeId]?.find(
      (tab) => tab.id === sourceTabId || tab.entityId === sourceTabId
    ) ?? selectActiveTabForWorktree(state, worktreeId)
  const context = state.activeView === 'work-board' ? board?.current : undefined
  origin = {
    targetWorktreeId: worktreeId,
    targetBrowserPageId: pageId,
    sourceView: state.activeView,
    sourceWorktreeId: worktreeId,
    sourceTabId: source?.id ?? null,
    sourceGroupId: source?.groupId ?? null,
    sourceLabel:
      withoutUrl(work?.label || source?.customLabel || source?.label || '') ||
      translate('agentPicker.surfaceChat', 'Chat'),
    workBoardContext: context && {
      ...context,
      selectedId: work?.id ?? context.selectedId,
      query: withoutUrl(context.query)
    }
  }
  stopWatching?.()
  stopWatching = useAppStore.subscribeKeys(
    [...SEAM_BROWSER_TAB_FIELDS, 'browserPagesByWorkspace', SEAM_TAB_MAP_FIELDS[1]],
    (next, previous) => {
      if (
        (next.browserTabsByWorktree[worktreeId] !== previous.browserTabsByWorktree[worktreeId] ||
          next.browserPagesByWorkspace !== previous.browserPagesByWorkspace ||
          next.unifiedTabsByWorktree[worktreeId] !== previous.unifiedTabsByWorktree[worktreeId]) &&
        !isWorkspaceBrowserPageOpen(next, worktreeId, pageId)
      ) {
        clearBrowserSessionReturnOrigin()
      }
    }
  )
  listeners.forEach((notify) => notify())
}

export function returnToBrowserSource() {
  if (!origin) {
    return
  }
  const { sourceView, sourceWorktreeId, sourceTabId, workBoardContext } = origin
  clearBrowserSessionReturnOrigin()
  const state = useAppStore.getState()
  if (workBoardContext) {
    board?.restore(workBoardContext)
  } else if (state.activeWorktreeId !== sourceWorktreeId) {
    state.setActiveWorktree(sourceWorktreeId)
  }
  if (state.activeView !== sourceView) {
    state.setActiveView(sourceView)
  }
  const tab = state.unifiedTabsByWorktree[sourceWorktreeId]?.find((item) => item.id === sourceTabId)
  if (tab) {
    state.focusGroup(sourceWorktreeId, tab.groupId)
    state.activateTab(tab.id, { worktreeId: sourceWorktreeId, preservePreview: true })
  }
}
