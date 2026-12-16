import { openWorkspaceHttpLink } from '@/lib/browser/navigation/open-workspace-http-link'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { SEAM_WORKSPACE_RECORD_FIELDS } from '@/store/workspace-layout/seam-record-fields'
import { useAppStore } from '@/store'
import { selectActiveTabForWorktree } from '@/store/slices/tabs/active-tab-selection'
import { worktreeGitCopyHostId } from '@/lib/workspace/ownership/worktree-git-copy'
import {
  isTabOwnedByThisWindow,
  ownerWindowKeyOfAgentSession,
  currentWindowKey,
  isWorkspaceOwnedByThisWindow
} from '@/lib/workspace/ownership/window-ownership-client'
import { holdEmptyWorkspaceDefaultSurfaceForLaunch } from '@/lib/workspace/activation/initial-surface/empty-workspace-default-surface-claims'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import { prepareWorkChatAfterRefresh } from '@/components/work-board/work-board-session'
import type { WorkBoardSession } from '../../../shared/work-items/work-board-session'
import {
  locateWork,
  lastWorkspace,
  rememberWorkspace,
  rememberTab,
  rememberedTab,
  tabBelongsTo,
  type WorkLocation
} from './work-tab-memory'

export type SessionFocusRequest = {
  workId: string
  link?: { url: string; label: string }
  key?: string
  target?: WorkBoardSession
  location?: WorkLocation
}
let navGeneration = 0
function unavailable() {
  return translate('workFirst.unavailable', 'Workspace unavailable in this window')
}
function sessionUnavailable() {
  return translate('workFirst.expired', 'This session is no longer available. Refresh and retry.')
}
function snapshot() {
  const s = useAppStore.getState()
  const tree = s.activeWorkspaceKey ?? s.activeWorktreeId
  return JSON.stringify([
    s.activeView,
    s.activeWorkspaceExecutionHostId,
    tree,
    tree && s.activeGroupIdByWorktree[tree],
    tree && selectActiveTabForWorktree(s, tree)?.id
  ])
}
function canDisplay({ worktreeId, host }: WorkLocation) {
  return (
    !!host &&
    worktreeGitCopyHostId(useAppStore.getState(), worktreeId) === host &&
    isWorkspaceOwnedByThisWindow(worktreeId, host)
  )
}
function findSession(location: WorkLocation, target: WorkBoardSession) {
  return useAppStore
    .getState()
    .unifiedTabsByWorktree[location.worktreeId]?.find(
      (tab) =>
        tab.contentType === (target.kind === 'chat' ? 'agent-session' : 'terminal') &&
        tab.entityId === target.sessionId &&
        tabBelongsTo(tab, location)
    )
}

// 控制器仅持有当前 Work 的展示资格，Tab 和 PTY 仍归窗口所有。
export function createWorkNavigation(primary: WorkLocation) {
  let displayed: WorkLocation | undefined
  let pending: AbortController | undefined
  function release() {
    pending?.abort()
    pending = undefined
    if (displayed) {
      rememberTab(displayed)
      if (useAppStore.getState().workBoardHostedWorktreeId === displayed.worktreeId) {
        useAppStore.setState({ workBoardHostedWorktreeId: null })
      }
      displayed = undefined
    }
  }
  function navigate(
    request: SessionFocusRequest | undefined,
    session: WorkBoardSession | undefined,
    consume: (request: SessionFocusRequest) => void,
    allowed: ReadonlySet<string>
  ) {
    if (!request && displayed && canDisplay(displayed)) {
      return
    }
    pending?.abort()
    const abort = new AbortController()
    pending = abort
    const generation = ++navGeneration
    const explicit = request?.target ?? (request?.key ? session : undefined)
    let location =
      request?.location ??
      (explicit ? locateWork(primary.workId, explicit.worktreeId) : lastWorkspace(primary, allowed))
    if (
      (!canDisplay(location) || !allowed.has(location.worktreeId)) &&
      !explicit &&
      location !== primary
    ) {
      toast.info(unavailable())
      location = primary
    }
    const { worktreeId, host } = location
    const target =
      explicit ?? (!request && session?.worktreeId === worktreeId ? session : undefined)
    let start = snapshot()
    const current = () =>
      !abort.signal.aborted &&
      generation === navGeneration &&
      start === snapshot() &&
      useAppStore.getState().activeView === 'work-board' &&
      canDisplay(location)
    function commit() {
      if (!current() || !host) {
        return false
      }
      if (displayed) {
        rememberTab(displayed)
      }
      const state = useAppStore.getState()
      if (!state.setActiveWorktree(worktreeId, host)) {
        return false
      }
      state.ensureWorktreeRootGroup(worktreeId)
      const remembered = state.rightSidebarTabByWorktree[worktreeId]
      rememberWorkspace(primary, location)
      displayed = location
      useAppStore.setState({
        workBoardHostedWorktreeId: worktreeId,
        ...(remembered ? { rightSidebarTab: remembered } : {})
      })
      start = snapshot()
      return true
    }
    async function run() {
      if (
        location.workId !== primary.workId ||
        (request && request.workId !== primary.workId) ||
        (target && target.worktreeId !== worktreeId) ||
        !canDisplay(location)
      ) {
        throw new Error(unavailable())
      }
      if (
        !isTabOwnedByThisWindow(worktreeId, location.tabId, host) ||
        (target?.kind === 'chat' &&
          ownerWindowKeyOfAgentSession(worktreeId, target.sessionId, host) !== currentWindowKey())
      ) {
        throw new Error(unavailable())
      }
      let tab = explicit ? findSession(location, explicit) : rememberedTab(location)
      if (location.tabId && !tab && !explicit) {
        toast.info(
          translate('workFirst.tabClosed', 'The original tab has closed. Returning to the task.')
        )
      }
      if (!explicit && !commit()) {
        throw new Error(unavailable())
      }
      if (request?.link) {
        // 工作台和来源上下文挂载后再记录浏览器返回位置。
        await Promise.resolve()
        if (
          current() &&
          !openWorkspaceHttpLink(
            { worktreeId, work: { id: request.workId, label: request.link.label } },
            request.link.url
          )
        ) {
          void openSystemHttpLink(request.link.url)
        }
        return
      }
      const active = selectActiveTabForWorktree(useAppStore.getState(), worktreeId)
      if (!explicit && !tab && active) {
        return
      }
      if (!tab && target) {
        if (host === 'local' && target.kind === 'chat') {
          // 等待期间即使手动切走又切回，旧请求也不能重新抢占焦点。
          const stop = useAppStore.subscribeKeys(
            [
              'activeView',
              'activeWorkspaceKey',
              'activeWorkspaceExecutionHostId',
              'activeWorktreeId',
              ...SEAM_WORKSPACE_RECORD_FIELDS
            ],
            () => {
              if (start !== snapshot()) {
                abort.abort()
              }
            }
          )
          try {
            await refreshLocalStructuredSessionWorktreeTabs(worktreeId)
            if (!current()) {
              return
            }
            await prepareWorkChatAfterRefresh(target, abort.signal)
          } finally {
            stop()
          }
          if (!current()) {
            return
          }
        }
        tab = findSession(location, target)
      }
      if (explicit && !tab) {
        throw new Error(sessionUnavailable())
      }
      if (!current()) {
        return
      }
      if (tab && !isTabOwnedByThisWindow(worktreeId, tab.id, host)) {
        throw new Error(unavailable())
      }
      if (explicit && !commit()) {
        throw new Error(unavailable())
      }
      if (tab) {
        const state = useAppStore.getState()
        state.focusGroup(worktreeId, tab.groupId)
        state.activateTab(tab.id, { worktreeId, preservePreview: true })
      }
    }
    const unhold =
      target?.kind === 'chat' && !selectActiveTabForWorktree(useAppStore.getState(), worktreeId)
        ? holdEmptyWorkspaceDefaultSurfaceForLaunch(worktreeId)
        : undefined
    abort.signal.addEventListener('abort', () => unhold?.(), { once: true })
    void run()
      .catch((error) => {
        if (!abort.signal.aborted && generation === navGeneration) {
          toast.error(String(error))
        }
      })
      .finally(() => {
        if (pending === abort) {
          pending = undefined
          unhold?.()
          if (request && generation === navGeneration) {
            consume(request)
          }
        }
      })
  }
  return { navigate, release }
}
