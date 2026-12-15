import type { QueuedMessageDrainDeps } from './structured-agent-session-queued-messages'
import { restoreJournalSqlFailure } from '../../agent-session-journal/journal-sql-failure'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import type { SqlAgentSessionJournal as AgentSessionJournal } from '../../agent-session-journal/journal-sql-store'
import type { StructuredAgentSessionCurrentWorkHost } from '../observations/structured-agent-session-host-current-work'
import { captureHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import { readJournalSqlWorkAnswerOnce } from '../../agent-session-journal/journal-sql-work-answer'
import { orchestrationMailNotice } from '../../../../shared/agent-session/journal/agent-session-message-source'
import type { JournalCurrentWorkAuthority } from '../../agent-session-journal/journal-observer-read'
import type { StructuredAgentSessionProviderChild } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionAdapter } from '../providers/structured-agent-session-adapter'
import { structuredAgentSessionChildAcceptsInput } from './structured-agent-session-input-readiness'
import { codexTurnOptionsDiffer } from '../options/structured-agent-session-message-options'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { queuedCardTurnOptions } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { QueuedMessageRow } from '../../agent-session-journal/queued-messages/queued-message-table'
import { StructuredAgentSessionObservedWork } from '../observations/structured-agent-session-observed-work'
import { structuredAgentSessionSendBlock } from '../operations/structured-agent-session-send-preparation'

/** Host-local gate shared by admission, drain and Send-now; automatic mail steering and Send-now may join active work. */
export type StructuredQueueHold = 'blocked' | 'working' | 'prompt'

/** Ended-generation leftovers must not hold the queue. */
export type StructuredQueueGateInput = {
  authority: JournalCurrentWorkAuthority
  record: AgentSessionRecord | null
  work: Pick<
    StructuredAgentSessionObservedWork,
    'working' | 'hasActionablePrompt' | 'actionablePrompts' | 'activeTurnId'
  >
}

export function structuredQueueHold(
  input: Pick<StructuredQueueGateInput, 'record' | 'work'>
): StructuredQueueHold | null {
  if (!input.record || structuredAgentSessionSendBlock(input.record)) {
    return 'blocked'
  }
  // Prompts outrank working because Send-now cannot override them.
  if (input.work.hasActionablePrompt()) {
    return 'prompt'
  }
  return input.work.working() ? 'working' : null
}

export function canSteerStructuredQueuedMessage(
  input: {
    record: AgentSessionRecord | null
    work: Pick<StructuredAgentSessionObservedWork, 'activeTurnId' | 'activeTurn'> | null
    child: StructuredAgentSessionProviderChild | null | undefined
    stopping: boolean
    adapter: StructuredAgentSessionAdapter
  },
  card: QueuedMessageRow
): boolean {
  const effectiveOptions = queuedCardTurnOptions(card, undefined, input.record ?? undefined)
  return Boolean(
    input.record &&
    input.work &&
    (!card.steerIntoTurnItemId ||
      card.steerIntoTurnItemId === input.work.activeTurn()?.item.itemId) &&
    input.child &&
    structuredAgentSessionChildAcceptsInput({ ...input, current: true }) &&
    (orchestrationMailNotice(card.body.from) ||
      !codexTurnOptionsDiffer(input.record, effectiveOptions, input.child, input.adapter))
  )
}

/** Null: live authority no longer matches the work the gate was asked to read at. */
export type QueueSendGate = (
  journal: AgentSessionJournal,
  cards: readonly QueuedMessageRow[]
) => Promise<
  | (StructuredQueueGateInput & {
      state: ReturnType<StructuredAgentSessionObservedWork['queueState']>
      selected: QueuedMessageRow | null
    })
  | null
>

export function structuredQueueSendGate(
  host: StructuredAgentSessionCurrentWorkHost & {
    store: Pick<AgentSessionRecordStore, 'getRecord'>
  },
  sessionId: string,
  now: () => number,
  captureSelection: QueuedMessageDrainDeps['captureSelection'],
  resolved?: StructuredAgentSessionObservedWork
): QueueSendGate {
  return async (journal, cards) => {
    const selection = cards.length ? await captureSelection(sessionId, journal) : undefined
    // One attempt, at the resolved frame's own authority when there is one.
    const answer = await readJournalSqlWorkAnswerOnce(
      journal,
      () => captureHostStructuredAgentSessionWork(host, sessionId, journal),
      {
        kind: 'input',
        resolved: resolved?.readSource,
        allowSteer: Boolean(
          selection?.child?.ready &&
          !selection.child.closing &&
          !selection.child.stopping &&
          selection.authority.child?.fence === selection.child.fence
        ),
        now: now(),
        facts: {
          ...journal.queuedMessages.facts(journal.queuedMessages.answerMail(cards)),
          controls: selection && {
            steering: selection.steering,
            cardPicksApply: selection.cardPicksApply,
            provider: selection.provider,
            providerSwitchedAtFence: selection.providerSwitchedAtFence
          },
          mailJoinsTurn: selection?.mailJoinsTurn
        }
      },
      resolved?.readSource?.authority ?? selection?.authority
    )
    if (!answer) {
      return null
    }
    const work = new StructuredAgentSessionObservedWork(journal, answer.state, journal.cursor())
    if ('failure' in answer.queue) {
      throw restoreJournalSqlFailure(answer.queue.failure)
    }
    return {
      record: host.store.getRecord(sessionId),
      authority: captureHostStructuredAgentSessionWork(host, sessionId, journal),
      work,
      state: work.queueState(),
      selected: answer.queue.card
    }
  }
}

/** Waiting and returned rows only. `paused` is a per-card hold (a failed conversion); a person's
 *  Stop pauses the queue, published once beside it. */
