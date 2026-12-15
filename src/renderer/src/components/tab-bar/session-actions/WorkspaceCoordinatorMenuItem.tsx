import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { trackBoardUsage } from '@/components/work-board/work-board-rpc'
import { MessageSquare } from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import type { RuntimeWorktreeSetResult } from '../../../../../shared/worktree/catalog/runtime-worktree-contracts'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { readHomeBotLookup } from '@/components/bots/bot-home-tab-order'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  workspaceCoordinatorKey,
  matchesWorkCoordinator
} from '../../../../../shared/work-items/work-coordinator-key'
import { isFloatingWorkspaceId } from '../../../../../shared/workspace/identity/floating-workspace-worktree'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isCoordinatorTab } from '../model/work-coordinator-binding'
import { useWorkCoordinatorBinding } from '../model/use-work-coordinator-binding'

async function bind(worktreeId: string, key: string | null, host?: ExecutionHostId) {
  const state = useAppStore.getState()
  const row = selectKnownWorktreeById(state, worktreeId, host)
  const target = runtimeTargetForWorktreeOwner(state, worktreeId, host)
  const selector = row?.identity ? `identity:${row.identity.key}` : `id:${worktreeId}`
  const result = await callRuntimeRpc<RuntimeWorktreeSetResult>(
    target,
    'worktree.set',
    { worktree: selector, coordinatorKey: key },
    { timeoutMs: 15_000 }
  )
  if (result.worktree.coordinatorKey !== key) {
    throw new Error(
      translate(
        'workspaceCoordinator.updateHost',
        'Update the host to manage the main conversation.'
      )
    )
  }
}

export function WorkspaceCoordinatorMenuItem({
  worktreeId,
  host,
  kind,
  entityId,
  providerSessionId,
  onChanged,
  menu
}: {
  worktreeId: string
  host?: ExecutionHostId
  kind: 'chat' | 'terminal'
  entityId: string
  onChanged?: () => void
  providerSessionId?: string
  menu: 'tab' | 'sidebar'
}) {
  const t = useTranslate()
  const binding = useWorkCoordinatorBinding(worktreeId, host)
  const selected = useAppStoreEntry(
    'unifiedTabsByWorktree',
    binding ? worktreeId : null,
    (tabs) => binding && tabs?.find((tab) => isCoordinatorTab(tab, binding))
  )
  if (isFloatingWorkspaceId(worktreeId) || readHomeBotLookup(worktreeId)?.(host)) {
    return null
  }
  const active =
    binding &&
    (matchesWorkCoordinator(binding.key, kind, entityId, providerSessionId) ||
      (selected?.entityId === entityId &&
        selected.contentType === (kind === 'chat' ? 'agent-session' : 'terminal')))
  const Item = menu === 'tab' ? ContextMenuItem : DropdownMenuItem
  return (
    <Item
      onSelect={() =>
        void bind(worktreeId, active ? null : workspaceCoordinatorKey(kind, entityId), host)
          .then(() => {
            trackBoardUsage('primary')
            onChanged?.()
          })
          .catch((error: unknown) => toast.error(String(error)))
      }
    >
      <MessageSquare className="size-3.5" />
      {active
        ? t('workspaceCoordinator.clear', 'Unset main conversation')
        : t('workspaceCoordinator.set', 'Set as main conversation')}
    </Item>
  )
}

async function createWorkspaceCoordinator(worktreeId: string, groupId: string) {
  const host = selectKnownWorktreeById(useAppStore.getState(), worktreeId)?.hostId
  const { launchAgentInNewTabWithOutcome } =
    await import('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab')
  const { settleAgentTabLaunch } =
    await import('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents')
  const launch = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    agent: 'antigravity',
    requestedSurface: 'chat',
    worktreeId,
    workspaceExecutionHostId: host,
    groupId
  })
  const result = await settleAgentTabLaunch(launch)
  if (result.kind === 'structured') {
    await bind(worktreeId, workspaceCoordinatorKey('chat', result.sessionId), host)
  } else if (result.kind !== 'failed' || !result.notified) {
    toast.error(
      translate(
        'workspaceCoordinator.unavailable',
        'Could not open an Antigravity chat in this workspace.'
      )
    )
  }
}

export function NewWorkspaceCoordinatorMenuItem({
  worktreeId,
  groupId
}: {
  worktreeId: string
  groupId: string
}) {
  const t = useTranslate()
  if (isFloatingWorkspaceId(worktreeId)) {
    return null
  }
  return (
    <DropdownMenuItem
      variant="create"
      onSelect={() =>
        void createWorkspaceCoordinator(worktreeId, groupId).catch((error: unknown) =>
          toast.error(String(error))
        )
      }
    >
      <MessageSquare className="size-4" />
      {t('workspaceCoordinator.create', 'New main conversation')}
    </DropdownMenuItem>
  )
}
