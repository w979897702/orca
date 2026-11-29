import { structuredAgentSessionPaneKey } from '../../../../src/shared/agent-session/view/structured-agent-session-projection'
import { makePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import { structuredOpenTabs } from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import { Modal } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { mobileWorkBoardSnapshot } from '../../../../src/shared/work-items/mobile-work-board'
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
        onOpenCoordinator={async (target, current) => {
          if (!client) {
            throw new Error(t('session.routeHelpers.disconnected', 'Disconnected'))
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
          const tab = tabs.find((row) =>
            target.kind === 'chat'
              ? row.type === 'agent-session' && row.sessionId === target.sessionId
              : row.type === 'terminal' &&
                (row.parentTabId ?? row.id) === target.sessionId &&
                typeof row.leafId === 'string'
          )
          if (!tab || (target.kind === 'terminal' && typeof tab.leafId !== 'string')) {
            throw new Error(
              t('workBoard.detail.coordinatorClosed', 'The coordinator tab is no longer open.')
            )
          }
          const paneKey =
            target.kind === 'terminal' && typeof tab.leafId === 'string'
              ? makePaneKey(target.sessionId, tab.leafId)
              : structuredAgentSessionPaneKey(tab.id, target.sessionId)
          onOpen(target.worktreeId, paneKey)
        }}
        onBack={onBack}
      />
    </Modal>
  )
}
