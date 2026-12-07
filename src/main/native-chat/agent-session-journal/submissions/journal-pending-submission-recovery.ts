import type { AgentJournalCursor } from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { JournalWriterOperation } from '../journal-writer-command'
import { journalSubmissionSelected } from '../journal-submission-selector'
import { DISPATCH_DOUBT_HOST_RESTARTED } from '../projection/journal-dispatch-doubt-reasons'
import type { AgentJournalDispatchRejection } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { isQueuedAgentJournalSubmission } from '../../../../shared/agent-session/requests/agent-session-queued-submission'
import type { ResolveDispatchInput } from '../journal-store-contracts'

export type JournalPendingSubmission = Pick<
  AgentJournalSubmission,
  'clientMessageId' | 'dispatchState' | 'handoverRecorded' | 'handedOverAt' | 'recovered'
> & { reason?: string | null }

export function journalPendingSubmissionResolutions(
  submissions: readonly JournalPendingSubmission[],
  fence: number,
  verdict: { reason: string } | { rejection: AgentJournalDispatchRejection }
): ResolveDispatchInput[] {
  return submissions
    .filter(
      (entry) =>
        !isQueuedAgentJournalSubmission(entry) &&
        (entry.dispatchState === 'pending' ||
          (entry.dispatchState === 'unknown' && entry.recovered !== true))
    )
    .map((entry) =>
      'rejection' in verdict
        ? {
            clientMessageId: entry.clientMessageId,
            state: 'rejected',
            ...verdict.rejection,
            fence,
            recovered: true
          }
        : {
            clientMessageId: entry.clientMessageId,
            state: 'unknown',
            reason:
              entry.dispatchState === 'unknown' && entry.reason != null
                ? entry.reason
                : verdict.reason,
            fence,
            recovered: true
          }
    )
}

export function journalRecoveryResolutions(
  submissions: AgentJournalSubmission[],
  operation: Extract<
    JournalWriterOperation,
    { kind: 'queued-reject' | 'pending-reject' | 'pending-unknown' }
  >,
  cursor: AgentJournalCursor
): ResolveDispatchInput[] {
  return operation.kind === 'queued-reject'
    ? submissions
        .filter(
          (entry) =>
            isQueuedAgentJournalSubmission(entry) &&
            (!operation.select || journalSubmissionSelected(operation.select, () => cursor)(entry))
        )
        .map((entry): ResolveDispatchInput => ({
          clientMessageId: entry.clientMessageId,
          state: 'rejected',
          ...operation.rejection,
          fence: operation.fence,
          recovered: true
        }))
    : journalPendingSubmissionResolutions(
        submissions,
        operation.fence,
        operation.kind === 'pending-reject'
          ? { rejection: operation.rejection }
          : { reason: operation.reason ?? DISPATCH_DOUBT_HOST_RESTARTED }
      )
}
