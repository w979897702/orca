import type { StructuredAgentSessionAttachContext } from '../acquisition/structured-agent-session-attach-context'
import { structuredAgentSessionFailureWordsContext } from '../operations/structured-agent-session-send-preparation'
import type { StructuredAgentSessionResumeOutcome } from './structured-agent-session-agent-start'
import { structuredAgentSessionStartFailure } from './structured-agent-session-failure-text'
import {
  recordStructuredAgentSessionStartFailure,
  refusedStructuredAgentSessionStart
} from './structured-agent-session-start-failure-row'

export async function recordStructuredAgentSessionFlightFailure(
  context: StructuredAgentSessionAttachContext,
  sessionId: string,
  settled: Extract<StructuredAgentSessionResumeOutcome, { ok: false }>,
  key: { generation: string | null | undefined; startedFor: string | undefined; attemptId: string }
): Promise<void> {
  const session = context.sessions.get(sessionId)
  if (!session) {
    return
  }
  const record = context.deps.store.getRecord(sessionId)
  const failure = refusedStructuredAgentSessionStart(record, settled)
  await recordStructuredAgentSessionStartFailure(
    { journal: session.journal, fence: record?.lease.runtimeFence ?? 0 },
    {
      startKey: key.generation ?? failure.startKey ?? key.startedFor ?? key.attemptId,
      ...structuredAgentSessionStartFailure(
        failure.cause,
        structuredAgentSessionFailureWordsContext(record)
      )
    },
    key.startedFor ?? null,
    session
  )
}
