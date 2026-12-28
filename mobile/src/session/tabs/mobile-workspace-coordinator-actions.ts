import { errorMessage } from '../../../../src/shared/errors/error-message'
import { MessageSquare } from 'lucide-react-native'
import type { Translate } from '../../i18n/mobile-i18n'
import { sessionWorktreeRecordSchema } from '../../worktree/catalog/session-worktree-record-reply-schema'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { createMobileStructuredAgentSession } from '../native-chat/agent-session/mobile-structured-agent-session-launch'
import type { MobileSessionGroups } from '../mobile-session-groups'
import type { MobileSessionTab } from './mobile-session-tabs'
import { mobileCoordinatorKey, workCoordinatorTab } from './use-default-work-coordinator-tab'
import { workspaceCoordinatorKey } from '../../../../src/shared/work-items/work-coordinator-key'
import type { ActionSheetAction } from '../../components/sheets/ActionSheetModal'

const setCoordinator = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'worktree.set-coordinator',
    method: 'worktree.set',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-coordinator', sessionWorktreeRecordSchema)
  })
)

export function workspaceCoordinatorActions(
  scope: Pick<
    MobileSessionGroups,
    'route' | 'workspace' | 'feedback' | 'nativeSessions' | 'connection' | 'bot'
  >,
  t: Translate,
  tab?: MobileSessionTab | null
): ActionSheetAction[] {
  const {
    connection: { client },
    route: { worktreeId },
    workspace: { coordinatorKey },
    feedback: { showToast }
  } = scope
  if (
    !client ||
    scope.connection.connState !== 'connected' ||
    scope.route.isFloatingWorkspaceRoute ||
    scope.bot.botNewTabActions
  ) {
    return []
  }
  const write = async (key: string | null) => {
    const reply = await setCoordinator.request(client, {
      worktree: `id:${worktreeId}`,
      coordinatorKey: key
    })
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    const read = setCoordinator.interpret(reply)
    if (!read.accepted || read.value?.coordinatorKey !== key) {
      throw new Error(
        t('workspaceCoordinator.updateHost', 'Update the host to manage the main conversation.')
      )
    }
  }
  const report = (error: unknown) => showToast(errorMessage(error))
  if (tab) {
    const next = mobileCoordinatorKey(tab)
    if (!next) {
      return []
    }
    const active = coordinatorKey && workCoordinatorTab([tab], coordinatorKey)
    return [
      {
        id: 'bindCoordinator',
        icon: MessageSquare,
        label: active
          ? t('workspaceCoordinator.clear', 'Unset main conversation')
          : t('workspaceCoordinator.set', 'Set as main conversation'),
        onPress: () => void write(active ? null : next).catch(report)
      }
    ]
  }
  const create = async () => {
    const result = await createMobileStructuredAgentSession(client, worktreeId, 'antigravity')
    if (result.kind !== 'created') {
      throw new Error(
        result.kind === 'unsupported'
          ? t(
              'workspaceCoordinator.unavailable',
              'Could not open an Antigravity chat in this workspace.'
            )
          : result.message
      )
    }
    await write(workspaceCoordinatorKey('chat', result.sessionId))
    await scope.nativeSessions.openNativeSession({
      kind: 'history',
      structuredSession: { workspaceId: worktreeId, sessionId: result.sessionId }
    })
  }
  return [
    {
      id: 'newCoordinator',
      icon: MessageSquare,
      label: t('workspaceCoordinator.create', 'New main conversation'),
      onPress: () => void create().catch(report)
    }
  ]
}
