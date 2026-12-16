import { worktreeGitCopyHostId } from '@/lib/workspace/ownership/worktree-git-copy'
import { isWorkspaceOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { ownerInputs } from '@/components/native-chat/session/status/structured-agent-session-tab-owner-cache'
import { trackBoardUsage, boardRpc } from './work-board-rpc'
import { createWorkspaceTabCloseCommands } from '@/lib/workspace/tabs/close/workspace-tab-close-commands'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import { useAppStore } from '@/store'
import { findStructuredAgentSessionTab } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { revealStructuredSession } from '@/lib/agent-session/open/structured-session-restore'
import { refreshLocalStructuredSessionWorktreeTabs } from '@/runtime/local-structured-session-tabs-sync/inventory-refresh'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { openOrchestrationWorker } from '@/lib/open-orchestration-worker'
import { openDesktopStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import type {
  WorkBoardReceipt,
  WorkBoardSession
} from '../../../../shared/work-items/work-board-session'

export function recordWorkBoardSession({
  workId,
  kind,
  sessionId,
  worktreeId,
  title
}: WorkBoardReceipt): void {
  void boardRpc('sessions.link', { id: workId, kind, sessionId, worktreeId, title })
    .then(() => trackBoardUsage('session'))
    .catch((error) => toast.error(String(error)))
}

export async function openWorkBoardSession(session: WorkBoardSession): Promise<void> {
  const { worktreeId, sessionId } = session
  const executionHostId = worktreeGitCopyHostId(useAppStore.getState(), worktreeId)
  if (executionHostId !== 'local' || !isWorkspaceOwnedByThisWindow(worktreeId, executionHostId)) {
    throw new Error(translate('workFirst.unavailable', 'Workspace unavailable in this window'))
  }
  if (session.kind === 'chat') {
    const result = await openDesktopStructuredSession(
      { kind: 'history', structuredSession: { workspaceId: worktreeId, sessionId } },
      { target: { kind: 'local' } }
    )
    if (result.kind !== 'opened') {
      throw new Error('Orca 无法打开原聊天')
    }
    return
  }
  const state = useAppStore.getState()
  const tab = workSessionTab(state, session)
  if (!tab && session.dispatchId) {
    openOrchestrationWorker(
      { dispatchId: session.dispatchId, worktreeId, title: session.title, chatSessionId: null },
      { kind: 'local' }
    )
    return
  }
  if (!tab || !activateAndRevealWorktree(worktreeId, { executionHostId })) {
    throw new Error('Orca 原终端已不可用')
  }
  useAppStore.getState().activateTab(tab.id, { worktreeId, preservePreview: true })
}

export { workSessionKey } from '../../../../shared/work-items/work-board-session'

export const localChatTarget = { kind: 'local' } as const

export { ownerInputs as workTabFields }

export function workChatTab(
  state: Pick<ReturnType<typeof useAppStore.getState>, (typeof ownerInputs)[number]>,
  session: Pick<WorkBoardSession, 'kind' | 'sessionId' | 'worktreeId'>
) {
  return findStructuredAgentSessionTab(
    state.unifiedTabsByWorktree,
    {
      workspaceId: session.worktreeId,
      sessionId: session.sessionId,
      target: localChatTarget
    },
    state
  )
}

export function workSessionTab(
  state: Pick<ReturnType<typeof useAppStore.getState>, (typeof ownerInputs)[number]>,
  session: Pick<WorkBoardSession, 'kind' | 'sessionId' | 'worktreeId'>
) {
  if (session.kind === 'chat') {
    return workChatTab(state, session)
  }
  return state.unifiedTabsByWorktree[session.worktreeId]?.find(
    (row) =>
      row.contentType === 'terminal' &&
      row.entityId === session.sessionId &&
      (!row.executionHostId || row.executionHostId === 'local')
  )
}

export async function closeWorkSession(
  item: { id: string; directDirectory?: boolean },
  session: WorkBoardSession,
  onClosed?: () => void,
  canClose?: () => boolean
) {
  const { worktreeId, kind, sessionId, title } = session
  const tab = workSessionTab(useAppStore.getState(), session)
  if (!tab) {
    onClosed?.()
    return
  }
  if (tab.isPinned) {
    return
  }
  // 原目录可继承尚未关联的终端，原生关闭前先保留 Work 的历史入口。
  if (item.directDirectory) {
    await boardRpc('sessions.link', { id: item.id, worktreeId, kind, sessionId, title })
  }
  const current = workSessionTab(useAppStore.getState(), session)
  if (!current) {
    onClosed?.()
    return
  }
  if (current.id !== tab.id || current.isPinned || (canClose && !canClose())) {
    return
  }
  if (kind === 'terminal') {
    closeTerminalTab(sessionId, { reason: 'user', preserveWorktreeSelection: true, onClosed })
  } else {
    createWorkspaceTabCloseCommands({ worktreeId, groupTabs: [current] }).closeItem(current.id, {
      whenEmptied: onClosed
    })
  }
}

export async function prepareWorkChat(
  session: Pick<WorkBoardSession, 'worktreeId' | 'sessionId' | 'kind'>,
  signal: AbortSignal
) {
  await refreshLocalStructuredSessionWorktreeTabs(session.worktreeId)
  return prepareWorkChatAfterRefresh(session, signal)
}

export async function prepareWorkChatAfterRefresh(
  session: Pick<WorkBoardSession, 'worktreeId' | 'sessionId' | 'kind'>,
  signal: AbortSignal
) {
  const { worktreeId, sessionId } = session
  if (signal.aborted || workChatTab(useAppStore.getState(), session)?.agentSessionAgent) {
    return
  }
  const result = await revealStructuredSession({
    worktreeId,
    sessionId,
    target: localChatTarget,
    presentation: 'background',
    signal
  })
  if (signal.aborted) {
    return
  }
  if (typeof result === 'object' && 'worktreeId' in result && result.worktreeId === worktreeId) {
    await refreshLocalStructuredSessionWorktreeTabs(worktreeId, { reacceptCurrentVersion: true })
    if (workChatTab(useAppStore.getState(), session)?.agentSessionAgent) {
      return
    }
  }
  throw new Error(translate('workBoard.native.chatUnavailable', 'This chat could not be opened.'))
}

export async function sendWorkCoordinatorInstruction(workId: string, text: string) {
  const { key, session } = await boardRpc('openCoordinator', {
    id: workId,
    presentation: 'background'
  })
  if (session?.kind !== 'chat') {
    throw new Error(
      translate(
        'workBoard.sentinel.chatRequired',
        'Select a native chat coordinator to send this instruction.'
      )
    )
  }
  const sender = await loadWorkChatSender()
  const { item } = await boardRpc('get', { id: workId })
  if (item.orcaCoordinator !== key) {
    throw new Error(
      translate('workBoard.sentinel.changed', 'The coordinator changed. Check the Work and retry.')
    )
  }
  const outcome = await sender(session.sessionId, text)
  if (outcome === 'unconfirmed') {
    throw new Error(
      translate(
        'workBoard.stages.unconfirmed',
        'Delivery is unconfirmed. Check the coordinator chat before retrying.'
      )
    )
  }
  if (outcome !== 'recorded') {
    throw new Error(translate('workBoard.sentinel.failed', 'The instruction could not be sent.'))
  }
  toast.success(translate('workBoard.sentinel.sent', 'Instruction sent to the coordinator'))
}

export async function loadWorkChatSender() {
  const { sendStructuredAgentSessionMessage } =
    await import('@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender')
  return (sessionId: string, text: string) =>
    sendStructuredAgentSessionMessage({
      sessionId,
      target: localChatTarget,
      text,
      delivery: 'queue-if-active',
      callerKeepsText: true
    })?.outcome
}
