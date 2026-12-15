import type { OrchestrationDb } from '../../db/orchestration-db'
import type { StructuredMailSendRow } from '../../db/messages/structured-mail-send-store'
import type { EscalationRetryConditions } from '../notifications/mail-pointer-repoint-scheduler'

export function releaseRefusedMail(
  db: OrchestrationDb,
  attempts: StructuredMailSendRow[],
  mailboxHandle: string,
  escalationIds: Set<string> | undefined,
  retry?: (
    messageId: string,
    mailbox: string,
    admitted: boolean,
    options?: EscalationRetryConditions
  ) => void
) {
  for (const attempt of attempts) {
    if (!retry || !escalationIds?.has(attempt.message_id)) {
      continue
    }
    const release = () => db.releaseStructuredMailSend(attempt)
    let cleanup: (() => void) | undefined
    try {
      release()
    } catch {
      cleanup = release
    }
    retry(attempt.message_id, mailboxHandle, false, cleanup ? { release: cleanup } : undefined)
  }
  for (const attempt of attempts) {
    if (!retry || !escalationIds?.has(attempt.message_id)) {
      db.releaseStructuredMailSend(attempt)
    }
  }
}
