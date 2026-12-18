import { releaseStageRequest } from '../../../../src/shared/work-items/release-workflow'
import { useWorkInboxCache } from '../../work-first/work-inbox-cache'
import { useMobileWorkTodos } from '../../work-board/use-mobile-work-todos'
import {
  docWatchAction,
  type BoardRequestMethod,
  type BoardChangeMethod
} from '../../work-board/doc-watch-actions'
import { versionReviewActions } from '../../work-board/version-review-actions'
import * as z from 'zod'
import { coordinator, stageResult, mutationResult } from './work-board-results'
import { mobileStructuredSessionOpenMessage } from '../../session/native-chat/agent-session/mobile-structured-session-open-message'
import { structuredSessionOpenFailure } from '../../../../src/shared/agent-session/view/open-structured-agent-session'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { structuredOpenReveal } from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import { hasOpenWorkTabs, terminalCoordinatorPane } from './work-board-session-tabs'
import {
  MobileBoardUsage,
  trackMobileUsage,
  useTrackBoardVisit
} from '../../work-board/feature-usage'
import { useMemo, useState } from 'react'
import { useWorkBoardRefresh } from './use-work-board-refresh'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { mobileWorkBoardReviewResult } from '../../../../src/shared/work-items/mobile-work-board'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { useBoardSnapshot } from './use-board-snapshot'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'

export default function HostWorkBoard({
  hostId,
  client,
  connected,
  hostName,
  subscribed,
  authFailed,
  reconnect,
  onOpenChanges,
  onOpen
}: {
  hostId: string
  client: RpcClient | null
  connected: boolean
  hostName: string
  subscribed: boolean
  authFailed: boolean
  reconnect: (() => void) | null
  onOpenChanges?: (worktreeId: string) => void
  onOpen: (worktreeId: string, paneKey?: string) => void
}) {
  const t = useMobileTranslation()
  const cache = useQueryClient()
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  function open(worktreeId: string, paneKey?: string) {
    setSelectedItemId(null)
    onOpen(worktreeId, paneKey)
  }
  // subscribed 由主机页的 useFocusEffect 驱动，嵌入式列表则跟随挂载状态。
  const connectedToHost = subscribed && connected && !authFailed && Boolean(client)
  const { board, denied, awaitingSnapshot, manualRefresh, setPage } = useBoardSnapshot(
    client,
    hostId,
    connectedToHost
  )
  const blocked = authFailed || denied
  const active = connectedToHost && !blocked
  useTrackBoardVisit(subscribed, active, client)
  const inbox = useWorkInboxCache(hostId, blocked ? undefined : board.data, connected && !blocked)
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
  // 先等首包，避免文档刷新在读失败后立刻触发第二轮重试。
  useWorkBoardRefresh(hostId, active && board.data ? client : null)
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
  async function updatePinCache(
    patch: { mobilePinnedCollapsed: boolean } | { pinnedWorkIds: string[] }
  ) {
    const queryKey = ['work-board', hostId]
    await cache.cancelQueries({ queryKey })
    cache.setQueryData<typeof board.data>(
      queryKey,
      (previous) => previous && { ...previous, ...patch }
    )
  }
  const todoWorkId = active && !authFailed ? selectedItemId : null
  const todos = useMobileWorkTodos(hostId, todoWorkId, request, change)
  const expired = () =>
    t('workFirst.expired', 'This session is no longer available. Refresh and retry.')
  async function revealCoordinator(
    target: z.infer<typeof coordinator>,
    current: () => boolean,
    reveal: (worktreeId: string, paneKey: string) => void | Promise<void> = open,
    explicit = false
  ) {
    if (!client || (explicit && !active)) {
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
      if (
        explicit &&
        (result.workspaceId !== target.worktreeId || result.sessionId !== target.sessionId)
      ) {
        throw new Error(expired())
      }
      return reveal(result.workspaceId, chatPaneKey(result.sessionId))
    }
    const paneKey = await terminalCoordinatorPane(client, target, current)
    if (!current()) {
      return
    }
    if (!paneKey) {
      throw new Error(
        explicit
          ? expired()
          : t('workBoard.detail.coordinatorClosed', 'The coordinator tab is no longer open.')
      )
    }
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
  const canReview = active && client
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
        {...(blocked ? {} : inbox)}
        syncing={active && awaitingSnapshot && !!inbox && board.isFetching}
        onOpenChanges={
          active && board.data && onOpenChanges
            ? (id) => {
                setSelectedItemId(null)
                onOpenChanges(id)
              }
            : undefined
        }
        onPage={setPage}
        onRefreshPrs={
          active
            ? async () => {
                await change('mobileRelay.workBoard.myOpenPrs.refresh', { force: true })
              }
            : undefined
        }
        key={hostId}
        {...{ hostId, hostName, unreadIds, selectedItemId }}
        disconnected={!connected || blocked}
        items={blocked ? [] : (inbox?.items ?? [])}
        loading={board.isFetching}
        error={
          blocked
            ? t('workFirst.repair', 'Pair this phone again to view tasks.')
            : !connected
              ? t('session.routeHelpers.disconnected', 'Disconnected')
              : (board.error?.message ?? null)
        }
        onRefresh={() => {
          trackMobileUsage(client, 'refresh')
          if (connected && !blocked) {
            manualRefresh.current = true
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
        onOpenCoordinator={async (item, current, selected, options) => {
          if (!client) {
            throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
          }
          const enter = async (worktreeId: string, paneKey?: string) => {
            // 切页后原页面的桥可能随即关闭，先发已读请求。
            const receipt =
              unreadScopeVersion && request('mobileRelay.workBoard.read', { id: item.id })
            trackMobileUsage(client, 'coordinator')
            open(worktreeId, paneKey)
            if (receipt) {
              await receipt
              void cache.invalidateQueries({ queryKey: unreadKey })
            }
          }
          if (options?.targetSession) {
            return revealCoordinator(options.targetSession, current, enter, true)
          }
          let target = item.coordinator
          if (selected || !target || item.stageContext?.archived) {
            const opened = await request('mobileRelay.workBoard.openCoordinator', {
              id: item.id,
              selected,
              presentation: 'background'
            })
            void board.refetch()
            target = z.object({ session: coordinator }).parse(opened).session
          } else if (
            !options?.focusCoordinator &&
            item.workspaceBinding === 'exclusive' &&
            current() &&
            (await hasOpenWorkTabs(client, target.worktreeId))
          ) {
            if (current()) {
              await enter(target.worktreeId)
            }
            return
          }
          await revealCoordinator(target, current, enter)
        }}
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
          todos,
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
            if (item.workflowPreset === 'release') {
              const { method, params } = releaseStageRequest(
                { ...item, groupName: item.group },
                stage
              )
              const result = mobileWorkBoardReviewResult.parse(
                await change(`mobileRelay.workBoard.${method}`, params)
              )
              await revealCoordinator(result.session, current)
              return
            }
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
        onSelectItem={setSelectedItemId}
        onSetPinnedCollapsed={async (collapsed) => {
          const { mobilePinnedCollapsed } = z
            .object({ mobilePinnedCollapsed: z.boolean() })
            .parse(
              await request('mobileRelay.workBoard.pins.set', { mobilePinnedCollapsed: collapsed })
            )
          await updatePinCache({ mobilePinnedCollapsed })
        }}
        onSetPins={async (ids) => {
          const { pinnedWorkIds } = z
            .object({ pinnedWorkIds: z.array(z.string()) })
            .parse(await request('mobileRelay.workBoard.pins.set', { ids }))
          await updatePinCache({ pinnedWorkIds })
        }}
      />
    </MobileBoardUsage.Provider>
  )
}
