import { useWorktreeGitCopyHostId } from '@/lib/workspace/ownership/worktree-git-copy'
import type { SessionFocusRequest } from './use-cockpit-session'
import {
  isWorkspaceOwnedByThisWindow,
  useWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
import { holdEmptyWorkspaceDefaultSurfaceForLaunch } from '@/lib/workspace/activation/initial-surface/empty-workspace-default-surface-claims'
import { workBoardHostsWorkspace } from '@/lib/workspace/activation/work-board-host'
import { useLayoutEffect } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useDisplayedWorkspace } from '@/work-first/workspace-presentation'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import {
  openWorkBoardSession,
  prepareWorkChatAfterRefresh,
  workSessionTab
} from './work-board-session'

function hasActiveTab(worktreeId: string) {
  const { groupsByWorktree, unifiedTabsByWorktree } = useAppStore.getState()
  return groupsByWorktree[worktreeId]?.some((group) =>
    unifiedTabsByWorktree[worktreeId]?.some(
      (tab) => tab.id === group.activeTabId && tab.groupId === group.id
    )
  )
}

export function WorkBoardNativeWorkspaceHost({
  worktreeId,
  session,
  focusRequest,
  consumeFocus
}: {
  worktreeId: string
  session?: WorkBoardSession
  focusRequest?: SessionFocusRequest
  consumeFocus: (request: SessionFocusRequest) => void
}) {
  const host = useWorktreeGitCopyHostId(worktreeId)
  const ownership = useWindowOwnershipSnapshot()
  const localOwner = host && isWorkspaceOwnedByThisWindow(worktreeId, host, ownership)
  useLayoutEffect(() => {
    const state = useAppStore.getState()
    if (!localOwner || state.activeView !== 'work-board') {
      return
    }
    if (!state.setActiveWorktree(worktreeId, host)) {
      return
    }
    state.ensureWorktreeRootGroup(worktreeId)
    const remembered = state.rightSidebarTabByWorktree[worktreeId]
    useAppStore.setState({
      workBoardHostedWorktreeId: worktreeId,
      ...(remembered ? { rightSidebarTab: remembered } : {})
    })
    return () => {
      if (useAppStore.getState().workBoardHostedWorktreeId === worktreeId) {
        useAppStore.setState({ workBoardHostedWorktreeId: null })
      }
    }
  }, [worktreeId, host, localOwner])
  const focused = focusRequest?.target ?? session
  const kind = focused?.kind
  const sessionId = focused?.worktreeId === worktreeId ? focused.sessionId : undefined
  useLayoutEffect(() => {
    if (!workBoardHostsWorkspace(useAppStore.getState(), worktreeId)) {
      return
    }
    const abort = new AbortController()
    // 空工作区恢复聊天期间，避免启动流程抢先创建默认终端。
    const release =
      kind === 'chat' && sessionId && !hasActiveTab(worktreeId)
        ? holdEmptyWorkspaceDefaultSurfaceForLaunch(worktreeId)
        : undefined
    async function restore() {
      if (focusRequest?.target && focusRequest.target.worktreeId !== worktreeId) {
        await openWorkBoardSession(focusRequest.target)
        return
      }
      const target = kind && sessionId ? { kind, sessionId, worktreeId } : null
      if (host === 'local') {
        await refreshLocalStructuredSessionWorktreeTabs(worktreeId)
      }
      if (!target || abort.signal.aborted || (!focusRequest && hasActiveTab(worktreeId))) {
        return
      }
      if (target.kind === 'chat') {
        await prepareWorkChatAfterRefresh(target, abort.signal)
        if (abort.signal.aborted || (!focusRequest && hasActiveTab(worktreeId))) {
          return
        }
      }
      const state = useAppStore.getState()
      const tab = workSessionTab(state, target)
      if (tab) {
        state.focusGroup(worktreeId, tab.groupId)
        state.activateTab(tab.id, { worktreeId, preservePreview: true })
      } else if (focusRequest?.target) {
        throw new Error(
          translate(
            'workBoard.reply.unavailable',
            'Could not open the original session. Try the coordinator instead.'
          )
        )
      }
    }
    void restore()
      .catch((error) => {
        if (!abort.signal.aborted) {
          toast.error(String(error))
        }
      })
      .finally(() => {
        release?.()
        if (focusRequest && !abort.signal.aborted) {
          consumeFocus(focusRequest)
        }
      })
    return () => {
      abort.abort()
      release?.()
    }
  }, [worktreeId, kind, sessionId, focusRequest, consumeFocus, host, localOwner])

  const t = useTranslate()
  const displayed = useDisplayedWorkspace()
  return displayed === worktreeId ? null : (
    <p role="status" className="m-auto text-sm text-muted-foreground">
      {localOwner
        ? t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
        : t('workFirst.unavailable', 'Workspace unavailable in this window')}
    </p>
  )
}
