import {
  knownWorktreeKeys,
  selectKnownWorktreeById
} from '@/store/workspaces/selection/known-worktree-selection'
import { useAppStoreFields, useAppStoreEntry } from '@/store/use-app-store-keys'
import type { SessionFocusRequest } from './use-cockpit-session'
import {
  isWorkspaceOwnedByThisWindow,
  useWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
import { holdEmptyWorkspaceDefaultSurfaceForLaunch } from '@/lib/workspace/activation/initial-surface/empty-workspace-default-surface-claims'
import { workBoardHostsWorkspace } from '@/lib/workspace/activation/work-board-host'
import { useLayoutEffect } from 'react'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { WorkspaceTabDragLayer } from '@/components/tab-group/WorkspaceTabDragLayer'
import { TabGroupSplitNodeTree } from '@/components/tab-group/TabGroupSplitNodeTree'
import { WorkspacePaneOverlayLayers } from '@/components/terminal/workbench/WorkspacePaneOverlayLayers'
import { useAppStore } from '@/store'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import {
  openWorkBoardSession,
  prepareWorkChatAfterRefresh,
  workSessionTab
} from './work-board-session'

const noPortals: [] = []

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
  workspacePath,
  session,
  focusRequest,
  consumeFocus
}: {
  worktreeId: string
  workspacePath?: string
  session?: WorkBoardSession
  focusRequest?: SessionFocusRequest
  consumeFocus: (request: SessionFocusRequest) => void
}) {
  const path =
    useAppStoreFields(
      knownWorktreeKeys,
      (s) => selectKnownWorktreeById(s, worktreeId, 'local')?.path
    ) ??
    workspacePath ??
    ''
  const localOwner = isWorkspaceOwnedByThisWindow(worktreeId, 'local', useWindowOwnershipSnapshot())
  const ownsHost = useAppStoreFields(['activeView', 'workBoardHostedWorktreeId'], (s) =>
    workBoardHostsWorkspace(s, worktreeId)
  )
  const layout = useAppStoreEntry('layoutByWorktree', worktreeId)
  const activeGroupId = useAppStoreEntry('activeGroupIdByWorktree', worktreeId)
  const firstGroupId = useAppStoreEntry(
    'groupsByWorktree',
    activeGroupId ? null : worktreeId,
    (groups) => groups?.[0]?.id
  )
  const focusedGroupId = activeGroupId ?? firstGroupId
  useLayoutEffect(() => {
    const state = useAppStore.getState()
    if (state.activeView !== 'work-board') {
      return
    }
    if (!state.setActiveWorktree(worktreeId, 'local')) {
      return
    }
    state.ensureWorktreeRootGroup(worktreeId)
    useAppStore.setState({ workBoardHostedWorktreeId: worktreeId })
    return () => {
      if (useAppStore.getState().workBoardHostedWorktreeId === worktreeId) {
        useAppStore.setState({ workBoardHostedWorktreeId: null })
      }
    }
  }, [worktreeId, localOwner])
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
      await refreshLocalStructuredSessionWorktreeTabs(worktreeId)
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
  }, [worktreeId, kind, sessionId, focusRequest, consumeFocus, localOwner])

  const tree = layout ?? (focusedGroupId && { type: 'leaf' as const, groupId: focusedGroupId })
  if (!localOwner || !ownsHost || !tree) {
    return null
  }
  return (
    <WorkspaceTabDragLayer worktreeId={worktreeId} enabled>
      {({ isTabDragActive, hoveredTabInsertion, setDragRootNode }) => (
        <div
          ref={setDragRootNode}
          data-work-board-workspace={worktreeId}
          tabIndex={-1}
          className="relative flex h-full min-h-0 min-w-0 overflow-hidden bg-app-canvas"
        >
          <TabGroupSplitNodeTree
            layout={tree}
            worktreeId={worktreeId}
            focusedGroupId={focusedGroupId}
            isWorktreeActive
            isTabDragActive={isTabDragActive}
            hoveredTabInsertion={hoveredTabInsertion}
            reservedTopRightWidth={0}
          />
          <WorkspacePaneOverlayLayers
            worktreeId={worktreeId}
            worktreePath={path}
            isVisible
            shouldMeasureHiddenWorktree={false}
            shouldColdParkTerminalPanes={false}
            isForceParked={false}
            activityTerminalPortals={noPortals}
            backgroundMountTabIds={null}
            activationDeferredMountTabIds={null}
            mountRetainedBrowserOverlay
            mountEmulatorOverlay
            useWindowChatSurface={false}
          />
        </div>
      )}
    </WorkspaceTabDragLayer>
  )
}
