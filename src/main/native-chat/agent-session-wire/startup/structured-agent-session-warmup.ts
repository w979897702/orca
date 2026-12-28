import { AGY_HOST_SELECTION } from '../../../antigravity/accounts/agy-account-selection'
import { isAntigravityHostAccountHome } from '../../../antigravity/acp/antigravity-host-acp'
import type { StructuredAgentSessionConversationLifetime } from '../host/structured-agent-session-host-types'
import { homedir } from 'node:os'
import type { ChatWarmup } from '#shared/native-chat/chat-warmup'
import { agyHomeUsesGateway } from '../../../antigravity/login/agy-non-google-auth'
import { onAgySharedServersRetire } from '../../../antigravity/login/agy-direct-login-revision'
import { lastAntigravityChatRunsInOrcaHome } from '../../../antigravity/chat/antigravity-chat-route'
import type { StructuredAgentSessionAttachContext as Context } from '../acquisition/structured-agent-session-attach-context'
import { hostStructuredAgentSessionCurrentWork } from '../observations/structured-agent-session-host-current-work'
import { claimStructuredAgentSessionAgent } from './structured-agent-session-agent-start'
import { WarmupTrace } from './structured-agent-session-warmup-trace'

type Candidate = {
  intent: ChatWarmup
  key: string
  valid: () => boolean
  dispose: () => void
  abort: AbortController
}

function fingerprint({ deps, sessions }: Context, i: ChatWarmup): string | null {
  const id = i.sessionId
  const record = deps.store.getRecord(id)
  const session = sessions.get(id)
  const auto = deps.usageLimitAutoContinue
  if (
    !record ||
    record.provider !== 'antigravity' ||
    !deps.store.isSessionTabVisible(id) ||
    deps.store.getSessionTabId(id) !== i.tabId ||
    !session ||
    session.journal.cursor().epoch !== i.epoch ||
    record.location.executionHostId !== 'local' ||
    record.location.wslDistro ||
    record.location.workspaceId !== i.workspaceId ||
    !record.options?.model ||
    !record.permissionMode ||
    !isAntigravityHostAccountHome(record.accountHome) ||
    AGY_HOST_SELECTION.target() !== '' ||
    !record.providerHandleChain.length ||
    record.lastTurn?.state !== 'settled' ||
    record.lastTurn.outcome !== 'success' ||
    !auto ||
    auto.isWorkspaceAsleep(i.workspaceId, 'local') ||
    deps.isReadOnlySession?.(id) ||
    deps.ephemeralSession?.(id) ||
    deps.sessionMembershipCurrent?.(id) === false ||
    lastAntigravityChatRunsInOrcaHome()
  ) {
    return null
  }
  const account = auto.launchAccountId?.(record)
  const witness = auto.accountWitness?.(record.provider)
  if (!account?.startsWith('auth:oauth-personal') || witness === undefined) {
    return null
  }
  return JSON.stringify([
    record.location,
    id,
    i.epoch,
    account,
    witness,
    record.accountHome,
    record.options,
    record.permissionMode
  ])
}

async function idle(ctx: Context, id: string): Promise<boolean> {
  const session = ctx.sessions.get(id)
  if (
    !session ||
    session.child ||
    session.switchCommand ||
    session.restartResume ||
    (session.lastEndedChild && session.lastEndedChild.cause !== 'evict') ||
    ctx.runtimeState.hasDeliveryWork(id) ||
    ctx.runtimeState.acquireAborts.has(id) ||
    ctx.runtimeState.startFlights.attempting(id)
  ) {
    return false
  }
  const record = ctx.deps.store.requireWritableRecord(id)
  if (record.lease.claimStatus !== 'released' || record.lease.unreconciled) {
    return false
  }
  const work = await hostStructuredAgentSessionCurrentWork(
    { store: ctx.deps.store, sessions: ctx.sessions },
    id
  )
  if (!work || work.activeTurnId() || work.hasActionablePrompt()) {
    return false
  }
  const input = await session.journal.reads.input({ kind: 'recoverable-submissions' })
  return !input.submissions.length
}

// 一个本地主机只持有一份未转交的预热，候选只保留最近一次编辑。
export class SessionWarmups {
  private active?: Candidate
  private next?: Candidate
  private disposed = false
  private retryAfter = 0
  private readonly retire = onAgySharedServersRetire(() => this.clear())
  constructor(
    private context: () => Context,
    private host: () => {
      subscribers: { subscriberCount: (id: string) => number }
      lifetime: Pick<StructuredAgentSessionConversationLifetime, 'idleSweep'>
    }
  ) {}
  request(intent: ChatWarmup, valid: () => boolean, dispose: () => void): void {
    const key =
      !this.disposed &&
      !this.context().sessions.get(intent.sessionId)?.child &&
      Date.now() >= this.retryAfter &&
      fingerprint(this.context(), intent)
    if (!key || key === this.active?.key || key === this.next?.key) {
      dispose()
      return
    }
    this.next?.dispose()
    this.next = { intent, key, valid, dispose, abort: new AbortController() }
    this.drain()
  }
  cancel(token: string): void {
    if (this.next?.intent.token === token) {
      this.next.dispose()
      this.next = undefined
    }
    if (this.active?.intent.token === token) {
      this.active.abort.abort()
    }
  }
  private clear(): void {
    this.next?.dispose()
    this.next = undefined
    this.active?.abort.abort()
  }
  dispose(): void {
    this.disposed = true
    this.retire()
    this.clear()
  }
  private drain(): void {
    if (this.active || !this.next || this.disposed) {
      return
    }
    const item = this.next
    this.active = item
    this.next = undefined
    void this.run(item)
      .catch(() => {
        this.retryAfter = Date.now() + 30000
      })
      .finally(() => {
        item.dispose()
        this.active = undefined
        this.drain()
      })
  }
  private async run(item: Candidate): Promise<void> {
    const ctx = this.context()
    const { intent: i, abort, key } = item
    const id = i.sessionId
    const valid = () =>
      !abort.signal.aborted &&
      item.valid() &&
      this.host().subscribers.subscriberCount(id) > 0 &&
      Math.abs(Date.now() - i.at) < 2500 &&
      Date.now() >= this.retryAfter &&
      fingerprint(ctx, i) === key
    if (
      !valid() ||
      !(await ctx.deps.resolveWorkspacePath?.(i.workspaceId)) ||
      !(await agyHomeUsesGateway(homedir(), process.env))
    ) {
      return
    }
    const transferred = Promise.withResolvers<void>()
    const trace = new WarmupTrace(id, i.at, () => transferred.resolve())
    const flights = ctx.runtimeState.startFlights
    try {
      const claim = await ctx.serialize(id, async () => {
        if (!valid() || !(await idle(ctx, id)) || !valid()) {
          return
        }
        trace.mark('claim')
        const result = await claimStructuredAgentSessionAgent(ctx, id, undefined, undefined, true)
        const flight = flights.get(id)
        const cancel = () => {
          void ctx
            .serialize(id, async () => {
              if (
                !flight ||
                trace.taken ||
                flights.get(id) !== flight ||
                ctx.sessions.get(id)?.child
              ) {
                return
              }
              const pending = await ctx.sessions
                .get(id)
                ?.journal.reads.input({ kind: 'recoverable-submissions' })
              if (!pending?.submissions.length && !trace.taken && flights.get(id) === flight) {
                trace.mark('cancel')
                flight.abort()
              }
            })
            .catch(() => trace.mark('failed'))
        }
        abort.signal.addEventListener('abort', cancel, { once: true })
        if (abort.signal.aborted) {
          cancel()
        }
        return result
      })
      if (!claim) {
        return
      }
      const outcome = await claim.outcome
      const child = ctx.sessions.get(id)?.child
      if (!outcome.ok || !child) {
        if (!abort.signal.aborted) {
          trace.mark('failed')
          this.retryAfter = Date.now() + 30000
        }
        await flights.attemptsEnded(id)
        return
      }
      trace.mark('ready')
      const guard = () => !trace.taken && ctx.sessions.get(id)?.child === child
      const timer = setTimeout(() => transferred.resolve(), 30000).unref()
      await transferred.promise
      clearTimeout(timer)
      if (guard()) {
        trace.mark('unused')
        await this.host().lifetime.idleSweep.release(id, true, undefined, guard)
      }
    } finally {
      if (!trace.taken) {
        trace.close()
      }
    }
  }
}
