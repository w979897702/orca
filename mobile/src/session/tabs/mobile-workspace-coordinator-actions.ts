import { MessageSquare } from 'lucide-react-native'
import { translate } from '../../i18n/mobile-i18n'
import { sessionWorktreeRecordSchema } from '../../worktree/catalog/session-worktree-record-reply-schema'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { createMobileStructuredAgentSession } from '../native-chat/agent-session/mobile-structured-agent-session-launch'
import type { MobileSessionController } from '../use-mobile-session-controller'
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
  scope: MobileSessionController,
  tab?: MobileSessionTab | null
): ActionSheetAction[] {
  const { client, worktreeId, coordinatorKey, showToast } = scope
  if (
    !client ||
    scope.connState !== 'connected' ||
    scope.isFloatingWorkspaceRoute ||
    scope.botNewTabActions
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
        translate(
          'workspaceCoordinator.updateHost',
          'Update the host to manage the main conversation.'
        )
      )
    }
  }
  const report = (error: unknown) =>
    showToast(error instanceof Error ? error.message : String(error))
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
          ? translate('workspaceCoordinator.clear', 'Unset main conversation')
          : translate('workspaceCoordinator.set', 'Set as main conversation'),
        onPress: () => void write(active ? null : next).catch(report)
      }
    ]
  }
  const create = async () => {
    const result = await createMobileStructuredAgentSession(client, worktreeId, 'antigravity')
    if (result.kind !== 'created') {
      throw new Error(
        result.kind === 'unsupported'
          ? translate(
              'workspaceCoordinator.unavailable',
              'Could not open an Antigravity chat in this workspace.'
            )
          : result.message
      )
    }
    await write(workspaceCoordinatorKey('chat', result.sessionId))
    await scope.openNativeSession({
      kind: 'history',
      structuredSession: { workspaceId: worktreeId, sessionId: result.sessionId }
    })
  }
  return [
    {
      id: 'newCoordinator',
      icon: MessageSquare,
      label: translate('workspaceCoordinator.create', 'New main conversation'),
      onPress: () => void create().catch(report)
    }
  ]
}
