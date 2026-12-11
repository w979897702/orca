import {
  docWatchAction,
  type BoardRequestMethod,
  type BoardChangeMethod
} from '../../work-board/doc-watch-actions'
import { versionReviewActions } from '../../work-board/version-review-actions'
import * as z from 'zod'
import { mobileStructuredSessionOpenMessage } from '../../session/native-chat/agent-session/mobile-structured-session-open-message'
import { structuredSessionOpenFailure } from '../../../../src/shared/agent-session/view/open-structured-agent-session'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { makePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import {
  structuredOpenTabs,
  structuredOpenReveal
} from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import {
  MobileBoardUsage,
  trackMobileUsage,
  useTrackBoardVisit
} from '../../work-board/feature-usage'
import { useMemo, useState } from 'react'
import { useWorkBoardRefresh } from './use-work-board-refresh'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  mobileWorkBoardReviewResult,
  mobileWorkBoardItem,
  mobileWorkBoardSnapshot
} from '../../../../src/shared/work-items/mobile-work-board'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'

const coordinator = mobileWorkBoardItem.shape.coordinator.unwrap()
const mutationResult = z.object({
  confirmation: z.array(z.string()).optional(),
  contextSyncWarning: z.string().nullish()
})
const stageResult = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('recorded'), session: coordinator }),
  z.object({ outcome: z.enum(['chatRequired', 'coordinatorChanged', 'unconfirmed']) }),
  z.object({ outcome: z.literal('sendFailed'), reason: z.string() })
])

export default function HostWorkBoard({
  hostId,
  client,
  connected,
  hostName,
  subscribed,
  authFailed,
  reconnect,
  onOpen
}: {
  hostId: string
  client: RpcClient | null
  connected: boolean
  hostName: string
  subscribed: boolean
  authFailed: boolean
  reconnect: (() => void) | null
  onOpen: (worktreeId: string, paneKey: string) => void
}) {
  const t = useMobileTranslation()
  const cache = useQueryClient()
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  function open(worktreeId: string, paneKey: string) {
    setSelectedItemId(null)
    onOpen(worktreeId, paneKey)
  }
  // subscribed 由主机页的 useFocusEffect 驱动，嵌入式列表则跟随挂载状态。
  const active = subscribed && connected && Boolean(client)
  useTrackBoardVisit(subscribed, active, client)
  const board = useQuery({
    queryKey: ['work-board', hostId],
    queryFn: async () => {
      if (!client) {
        throw new Error(t('common.waitingForHost', 'Waiting for host…'))
      }
      const reply = await client.sendRequest('mobileRelay.workBoard', undefined, {
        failWhenDisconnected: true
      })
      if (!reply.ok) {
        throw new Error(
          isMobileMethodUnavailableError(reply.error.code, reply.error.message)
            ? t('components.protocolBlockScreen.updateDesktopTitle', 'Update Orca on this host')
            : reply.error.message
        )
      }
      const snapshot = mobileWorkBoardSnapshot.parse(reply.result)
      if (snapshot.unreadScopeVersion) {
        void cache.invalidateQueries(
          { queryKey: ['work-board-unread', hostId, snapshot.unreadScopeVersion] },
          { cancelRefetch: false }
        )
      }
      return snapshot
    },
    enabled: active,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: 30_000
  })
  const unreadScopeVersion = board.data?.unreadScopeVersion
  const unreadKey = ['work-board-unread', hostId, unreadScopeVersion] as const
  const unread = useQuery({
    queryKey: unreadKey,
    enabled: active && !authFailed && Boolean(unreadScopeVersion),
    queryFn: async ({ signal }) => {
      if (!client || !unreadScopeVersion) {
        throw new Error('work_board_unread_unavailable')
      }
      const reply = await client.sendRequest(
        'mobileRelay.workBoard.unread.watch',
        {},
        { signal, failWhenDisconnected: true, timeoutMs: 8000 }
      )
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      return z.array(z.string()).parse(reply.result)
    },
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 3000
  })
  useWorkBoardRefresh(hostId, active ? client : null)
  const unreadIds = useMemo(() => new Set(unread.data), [unread.data])

  async function request(method: BoardRequestMethod, input: unknown) {
    if (!client || !connected) {
      throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
    }
    const reply = await client.sendRequest(method, input, { failWhenDisconnected: true })
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    return reply.result
  }
  async function change(method: BoardChangeMethod, input: unknown) {
    try {
      return await request(method, input)
    } catch (error) {
      if (method === 'mobileRelay.workBoard.stage.run' && isRpcDeliveryUnknown(error)) {
        throw new Error(
          t(
            'workBoard.stages.unconfirmed',
            'Delivery is unconfirmed. Check the coordinator chat before retrying.'
          )
        )
      }
      throw error
    } finally {
      await board.refetch()
    }
  }
  async function revealCoordinator(
    target: z.infer<typeof coordinator>,
    current: () => boolean,
    reveal: (worktreeId: string, paneKey: string) => void | Promise<void> = open
  ) {
    if (!client) {
      throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
    }
    if (!current()) {
      return
    }
    if (target.kind === 'chat') {
      const reply = await structuredOpenReveal.request(
        client,
        { sessionId: target.sessionId, navigation: 'caller' },
        { failWhenDisconnected: true }
      )
      if (!current()) {
        return
      }
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      const result = structuredOpenReveal.interpret(reply)
      if (!result.ok) {
        const failure = structuredSessionOpenFailure(result.refusal)
        throw new Error(
          mobileStructuredSessionOpenMessage(
            failure.reason,
            undefined,
            failure.surface,
            failure.workspaceKind
          )
        )
      }
      return reveal(result.workspaceId, chatPaneKey(result.sessionId))
    }
    const reply = await structuredOpenTabs.request(
      client,
      { worktree: 'id:' + target.worktreeId },
      { failWhenDisconnected: true, timeoutMs: 8000 }
    )
    if (!current()) {
      return
    }
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    const tabs = structuredOpenTabs.interpret(reply).tabs
    const tab = tabs.find(
      (row) =>
        row.type === 'terminal' &&
        (row.parentTabId ?? row.id) === target.sessionId &&
        typeof row.leafId === 'string'
    )
    if (!tab || typeof tab.leafId !== 'string') {
      throw new Error(
        t('workBoard.detail.coordinatorClosed', 'The coordinator tab is no longer open.')
      )
    }
    const paneKey = makePaneKey(target.sessionId, tab.leafId)
    return reveal(target.worktreeId, paneKey)
  }
  async function finishInstruction(result: z.infer<typeof stageResult>, current: () => boolean) {
    switch (result.outcome) {
      case 'recorded':
        await revealCoordinator(result.session, current)
        return
      case 'chatRequired':
        throw new Error(
          t(
            'workBoard.stages.chatRequired',
            'Choose a native chat as the coordinator to run a stage.'
          )
        )
      case 'coordinatorChanged':
        throw new Error(
          t('workBoard.stages.coordinatorChanged', 'The coordinator changed. Run the stage again.')
        )
      case 'unconfirmed':
        throw new Error(
          t(
            'workBoard.stages.unconfirmed',
            'Delivery is unconfirmed. Check the coordinator chat before retrying.'
          )
        )
      case 'sendFailed':
        throw new Error(
          [t('workBoard.stages.sendFailed', 'The stage instruction was not sent.'), result.reason]
            .filter(Boolean)
            .join(' ')
        )
    }
  }
  const canReview = !authFailed && client
  async function showReview(response: unknown, current: () => boolean, close: () => void) {
    const { session } = mobileWorkBoardReviewResult.parse(response)
    await revealCoordinator(session, current, (id, pane) => {
      close()
      open(id, pane)
    })
  }
  return (
    <MobileBoardUsage.Provider value={client}>
      <MobileWorkBoard
        key={hostId}
        hostId={hostId}
        calendar={authFailed ? undefined : board.data?.calendar}
        prStatuses={authFailed ? undefined : board.data?.prStatuses}
        scheduleChanges={authFailed ? undefined : board.data?.scheduleChanges}
        scheduleUnreadCount={authFailed ? undefined : board.data?.scheduleUnreadCount}
        hostName={hostName}
        disconnected={!connected}
        unreadIds={unreadIds}
        items={authFailed ? [] : (board.data?.items ?? [])}
        loading={board.isFetching}
        error={
          !connected
            ? t('session.routeHelpers.disconnected', 'Disconnected')
            : (board.error?.message ?? null)
        }
        onRefresh={() => {
          trackMobileUsage(client, 'refresh')
          if (connected) {
            void board.refetch()
          } else {
            reconnect?.()
          }
        }}
        onCreate={async (input) => {
          const created = z
            .object({ id: z.string().min(1) })
            .parse(await request('mobileRelay.workBoard.create', input))
          void board.refetch()
          return created.id
        }}
        onChoices={async (id) =>
          z
            .array(z.object({ key: z.string(), title: z.string(), agent: z.string() }))
            .parse(await request('mobileRelay.workBoard.coordinatorChoices', { id }))
        }
        {...(canReview ? versionReviewActions(request, board.refetch, showReview) : {})}
        dataReviewAcks={authFailed ? undefined : board.data?.dataReviewAcks}
        onOpenCoordinator={async (item, current, selected) => {
          if (!client) {
            throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
          }
          let target = item.coordinator
          if (selected || !target) {
            const opened = await request('mobileRelay.workBoard.openCoordinator', {
              id: item.id,
              selected,
              presentation: 'background'
            })
            void board.refetch()
            target = z.object({ session: coordinator }).parse(opened).session
          }
          await revealCoordinator(target, current, async (worktreeId, paneKey) => {
            // 会话已确认可打开；先向主机发已读请求，切页后原页面的桥可能随即关闭。
            const receipt =
              unreadScopeVersion && request('mobileRelay.workBoard.read', { id: item.id })
            trackMobileUsage(client, 'coordinator')
            open(worktreeId, paneKey)
            if (receipt) {
              await receipt
              void cache.invalidateQueries({ queryKey: unreadKey })
            }
          })
        }}
        docWatch={authFailed ? undefined : board.data?.docWatch}
        onDocAction={docWatchAction(change, async (id, current) =>
          finishInstruction(
            stageResult.parse(
              await change('mobileRelay.workBoard.stage.run', { id, action: 'review_docs' })
            ),
            current
          )
        )}
        onRepair={async (item, prUrl, action, current) => {
          const result = stageResult.parse(
            await change('mobileRelay.workBoard.stage.run', { id: item.id, prUrl, action })
          )
          await finishInstruction(result, current)
        }}
        workflowActions={{
          update: async (id, ifVersion, patch) =>
            mutationResult.parse(
              await change('mobileRelay.workBoard.update', { id, ifVersion, ...patch })
            ),
          setPilot: async (id, untilStage) =>
            mutationResult.parse(
              await change('mobileRelay.workBoard.autoPilot.set', { id, untilStage })
            ),
          setStage: async (item, stage, status) => {
            await change('mobileRelay.workBoard.stage.set', {
              id: item.id,
              stage,
              status,
              ifStageUpdatedAt: item.workflowStages?.[stage]?.updatedAt ?? null
            })
          },
          runStage: async (item, stage, current) => {
            const result = stageResult.parse(
              await change('mobileRelay.workBoard.stage.run', {
                id: item.id,
                stage,
                ifStageUpdatedAt: item.workflowStages?.[stage]?.updatedAt ?? null
              })
            )
            await finishInstruction(result, current)
          }
        }}
        selectedItemId={selectedItemId}
        onSelectItem={setSelectedItemId}
        pinnedWorkIds={authFailed ? undefined : board.data?.pinnedWorkIds}
        mobilePinnedCollapsed={authFailed ? undefined : board.data?.mobilePinnedCollapsed}
        onSetPinnedCollapsed={async (collapsed) => {
          const { mobilePinnedCollapsed } = z
            .object({ mobilePinnedCollapsed: z.boolean() })
            .parse(
              await request('mobileRelay.workBoard.pins.set', { mobilePinnedCollapsed: collapsed })
            )
          const queryKey = ['work-board', hostId]
          await cache.cancelQueries({ queryKey })
          cache.setQueryData<typeof board.data>(
            queryKey,
            (previous) => previous && { ...previous, mobilePinnedCollapsed }
          )
        }}
        onSetPins={async (ids) => {
          const { pinnedWorkIds } = z
            .object({ pinnedWorkIds: z.array(z.string()) })
            .parse(await request('mobileRelay.workBoard.pins.set', { ids }))
          const queryKey = ['work-board', hostId]
          await cache.cancelQueries({ queryKey })
          cache.setQueryData<typeof board.data>(
            queryKey,
            (previous) => previous && { ...previous, pinnedWorkIds }
          )
        }}
      />
    </MobileBoardUsage.Provider>
  )
}
