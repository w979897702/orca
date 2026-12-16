import { startSpan } from '../../../observability/tracer'

let sequence = 0
const traces = new Map<string, WarmupTrace>()
type Phase =
  | 'edit'
  | 'claim'
  | 'ready'
  | 'send'
  | 'hit'
  | 'handover'
  | 'accepted'
  | 'firstText'
  | 'unused'
  | 'cancel'
  | 'failed'

export class WarmupTrace {
  private readonly id = ++sequence
  private readonly phases = new Set<Phase>()
  private readonly expiry = setTimeout(() => this.close(), 120000).unref()
  constructor(
    private session: string,
    private at: number,
    private transfer: () => void
  ) {
    traces.set(session, this)
    this.mark('edit')
  }
  get taken() {
    return this.phases.has('send')
  }
  mark(phase: Phase): void {
    if (this.phases.has(phase)) {
      return
    }
    if (phase === 'firstText' && !this.phases.has('handover')) {
      return
    }
    this.phases.add(phase)
    const attributes = {
      id: this.id,
      phase,
      elapsedMs: phase === 'edit' ? 0 : Date.now() - this.at
    }
    startSpan('agentSession.warmup', { attributes }).end()
    if (phase === 'send') {
      this.transfer()
      if (this.phases.has('ready')) {
        this.mark('hit')
      }
    }
    if (phase === 'ready' && this.taken) {
      this.mark('hit')
    }
    if (
      (phase === 'firstText' && this.phases.has('accepted')) ||
      (phase === 'accepted' && this.phases.has('firstText'))
    ) {
      this.close()
    }
  }
  close(): void {
    clearTimeout(this.expiry)
    if (traces.get(this.session) === this) {
      traces.delete(this.session)
    }
  }
}

export function warmupPhase(sessionId: string, phase: Phase): void {
  traces.get(sessionId)?.mark(phase)
}
