import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { useAppStore } from '@/store'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import {
  ORCHESTRATION_SESSION_WORKERS_METHOD,
  type OrchestrationSessionWorkersResult
} from '../../../../shared/orchestration-session-workers'

export async function readWorkBoardActivity(key: string) {
  const chat = key.startsWith('orca:chat:')
  const terminal = key.startsWith('orca:terminal:')
  const statuses = useAppStore.getState().agentStatusByPaneKey
  const row = chat
    ? statuses.get(chatPaneKey(key.slice('orca:chat:'.length)))
    : Array.from(statuses.values()).find(
        (entry) =>
          !entry.connectionId &&
          (terminal
            ? entry.paneKey.split(':')[0] === key.slice('orca:terminal:'.length)
            : entry.agentType === 'codex' && entry.providerSession?.id === key)
      )
  const session = chat ? key.slice('orca:chat:'.length) : row?.orcaSessionId
  const waiting = Boolean(
    row && !row.restoredUnconfirmed && (row.mainAgent?.state ?? row.state) === 'waiting'
  )
  if (!session) {
    return { waiting, workers: [] }
  }
  const { workers } = await callRuntimeRpc<OrchestrationSessionWorkersResult>(
    { kind: 'local' },
    ORCHESTRATION_SESSION_WORKERS_METHOD,
    { session },
    { suppressFeatureInteraction: true, background: true }
  )
  return {
    waiting,
    workers: workers
      .filter(
        (worker) =>
          worker.host === 'local' && worker.worktreeId && (worker.chatSessionId || worker.paneKey)
      )
      .map((worker) => ({
        dispatchId: worker.dispatchId,
        kind: worker.chatSessionId ? 'chat' : 'terminal',
        sessionId: worker.chatSessionId ?? worker.paneKey!.split(':')[0],
        worktreeId: worker.worktreeId,
        title: worker.title,
        agent: worker.agent,
        state: worker.state,
        pending: !!(
          worker.pendingQuestion ||
          worker.backgroundWait ||
          worker.liveness === 'unverifiable'
        ),
        running: worker.liveness === 'live' && worker.activity === 'working',
        waiting:
          worker.liveness === 'live' &&
          (worker.activity === 'waiting' ||
            worker.activity === 'blocked' ||
            worker.pendingQuestion === true),
        updatedAt: worker.settledAt ?? worker.progressUpdatedAt ?? worker.startedAt,
        createdAt: new Date(worker.startedAt).toISOString()
      }))
  }
}

export function withWorkWorkers(
  linked: WorkBoardSession[] | undefined,
  activity?: Awaited<ReturnType<typeof readWorkBoardActivity>>
) {
  const sessions = [...(linked ?? [])]
  for (const w of activity?.workers ?? []) {
    if (!w.sessionId || !w.worktreeId || (w.kind !== 'chat' && w.kind !== 'terminal')) {
      continue
    }
    const index = sessions.findIndex(
      (s) => s.worktreeId === w.worktreeId && s.kind === w.kind && s.sessionId === w.sessionId
    )
    const previous = sessions[index]
    const next: WorkBoardSession = {
      ...previous,
      kind: w.kind,
      sessionId: w.sessionId,
      worktreeId: w.worktreeId,
      title: previous?.title || w.title,
      dispatchId: w.dispatchId,
      agent: w.agent ?? previous?.agent,
      running: previous?.running || w.running,
      updatedAt: new Date(
        Math.max(Date.parse(previous?.updatedAt ?? '') || 0, w.updatedAt)
      ).toISOString()
    }
    if (index === -1) {
      sessions.push(next)
    } else {
      sessions[index] = next
    }
  }
  return sessions
}
