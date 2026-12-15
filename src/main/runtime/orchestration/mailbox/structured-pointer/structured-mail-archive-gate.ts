import { onArchiveRecovery } from '../../../../work-board/archived-session-wake'
import type { StructuredPointerDeliveryDependencies } from './structured-mailbox-pointer-host-contract'
import type { OrchestrationMessageWaiter } from '../terminal-pointer/mailbox-pointer-eligibility'
import type { StructuredMailAuthority } from '../structured-mail/structured-mail-custody'
import type { StructuredMailOverdue } from '../structured-mail/structured-mail-overdue'
import type { StructuredMailSettledState } from '../structured-mail/structured-mail-settled-state'
import type { StructuredMailStartRetry } from '../structured-mail/structured-mail-start-retry'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { ownerAdjustedOwed } from '../../structured-mail-owner-narrowing'
import { restoredMailNeedsRunningAgent } from './restored-mail-admission'
import { settleStructuredMailSends } from '../structured-mail/structured-mail-settlement'

export class MailArchiveGate<T extends OrchestrationMessageWaiter> {
  private readonly suspended = new Map<string, { id: string; stop: () => void }>()
  constructor(
    private readonly deps: StructuredPointerDeliveryDependencies<T>,
    private readonly ended: (h: string) => boolean,
    private readonly stopTimer: (h: string, id: string) => void,
    private readonly resume: (id: string) => void
  ) {}
  forget(handle: string) {
    this.suspended.get(handle)?.stop()
    this.suspended.delete(handle)
  }
  has(handle: string, id: string) {
    return this.suspended.get(handle)?.id === id
  }
  forgetSession(sessionId: string) {
    for (const [handle, pending] of this.suspended) {
      if (pending.id === sessionId) {
        pending.stop()
        this.suspended.delete(handle)
      }
    }
  }
  pause = async (handle: string, id: string) => {
    const target = await this.deps.host.archived?.(id)
    if (this.deps.resolveStructuredTarget(handle)?.sessionId !== id || this.ended(handle)) {
      return false
    }
    this.suspended.get(handle)?.stop()
    this.suspended.delete(handle)
    if (!target) {
      return false
    }
    this.stopTimer(handle, id)
    const stop = onArchiveRecovery(target, () => {
      this.suspended.delete(handle)
      this.resume(id)
    })
    this.suspended.set(handle, { id, stop })
    return true
  }
}

export class MailSettlement<T extends OrchestrationMessageWaiter> {
  constructor(
    private readonly deps: StructuredPointerDeliveryDependencies<T>,
    private readonly archive: MailArchiveGate<T>,
    private readonly authority: StructuredMailAuthority,
    private readonly settledState: StructuredMailSettledState,
    private readonly overdue: StructuredMailOverdue,
    private readonly startRetry: StructuredMailStartRetry
  ) {}
  async read(db: OrchestrationDb, mailboxHandle: string) {
    const owner = this.deps.resolveStructuredTarget(mailboxHandle)?.sessionId ?? null
    const result =
      this.settledState.needsSettling(mailboxHandle, owner) || this.authority.ended(mailboxHandle)
        ? await this.settledState.settle(mailboxHandle, owner, () =>
            settleStructuredMailSends({
              db,
              mailboxHandle,
              host: this.deps.host.archived
                ? {
                    ...this.deps.host,
                    wakeQueue: async (id, handle) => {
                      if (
                        !(await this.archive.pause(mailboxHandle, id)) &&
                        this.deps.resolveStructuredTarget(mailboxHandle)?.sessionId === id
                      ) {
                        await this.deps.host.wakeQueue(id, handle)
                      }
                    }
                  }
                : this.deps.host,
              cliCommand: this.deps.getCliCommand(),
              repoint: (row) => this.authority.repointOnce(row),
              overdue: this.overdue.forMailbox(mailboxHandle, this.deps.host),
              retryRejected: this.startRetry.forMailbox(
                mailboxHandle,
                this.deps.host.mailHeld,
                restoredMailNeedsRunningAgent(mailboxHandle)
              ),
              owed: (sid, ids) =>
                ownerAdjustedOwed(
                  this.authority.owedTo(sid, mailboxHandle, ids),
                  this.deps.host,
                  sid,
                  ids,
                  db
                )
            })
          )
        : // Not settled this pass: what is still in the chat is unknown here.
          { outstanding: undefined, resend: [], released: false }

    if (
      owner &&
      this.deps.host.archived &&
      (result.outstanding?.size || result.resend.length || this.archive.has(mailboxHandle, owner))
    ) {
      await this.archive.pause(mailboxHandle, owner)
    }
    return result
  }
}
