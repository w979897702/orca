import * as z from 'zod'
import { mobileStructuredSessionOpenMessage } from '../../session/native-chat/agent-session/mobile-structured-session-open-message'
import { structuredSessionOpenFailure } from '../../../../src/shared/agent-session/view/open-structured-agent-session'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { makePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import {
  structuredOpenTabs,
  structuredOpenReveal
} from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import { Modal } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import {
  mobileWorkBoardItem,
  mobileWorkBoardSnapshot
} from '../../../../src/shared/work-items/mobile-work-board'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { useBackClaim } from '../../navigation/use-back-claim'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'

export default function HostWorkBoard({
  hostId,
  client,
  connected,
  hostName,
  authFailed,
  reconnect,
  onOpen,
  onBack
}: {
  hostId: string
  client: RpcClient | null
  connected: boolean
  hostName: string
  authFailed: boolean
  reconnect: (() => void) | null
  onOpen: (worktreeId: string, paneKey: string) => void
  onBack: () => void
}) {
  const t = useMobileTranslation()
  useBackClaim(() => {
    onBack()
    return true
  })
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
      return mobileWorkBoardSnapshot.parse(reply.result)
    },
    enabled: connected && Boolean(client),
    retry: false,
    refetchInterval: 30_000
  })
  async function request(
    method:
      | 'mobileRelay.workBoard.create'
      | 'mobileRelay.workBoard.coordinatorChoices'
      | 'mobileRelay.workBoard.openCoordinator',
    input: unknown
  ) {
    if (!client || !connected) {
      throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
    }
    const reply = await client.sendRequest(method, input, { failWhenDisconnected: true })
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    return reply.result
  }
  return (
    <Modal visible animationType="slide" onRequestClose={onBack}>
      <MobileWorkBoard
        hostName={hostName}
        disconnected={!connected}
        items={authFailed ? [] : (board.data?.items ?? [])}
        loading={board.isFetching}
        error={
          !connected
            ? t('session.routeHelpers.disconnected', 'Disconnected')
            : (board.error?.message ?? null)
        }
        onRefresh={() => {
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
        onOpenCoordinator={async (item, current, selected) => {
          if (!client) {
            throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
          }
          let target = item.coordinator
          if (!target) {
            const result = await request('mobileRelay.workBoard.openCoordinator', {
              id: item.id,
              selected
            })
            void board.refetch()
            target = z
              .object({ session: mobileWorkBoardItem.shape.coordinator.unwrap() })
              .parse(result).session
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
            onOpen(result.workspaceId, chatPaneKey(result.sessionId))
            return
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
          onOpen(target.worktreeId, makePaneKey(target.sessionId, tab.leafId))
        }}
        onBack={onBack}
      />
    </Modal>
  )
}
