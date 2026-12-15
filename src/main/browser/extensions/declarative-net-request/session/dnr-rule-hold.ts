import { requestTiming } from '../../../sessions/requests/browser-navigation-timing'
// Chrome holds requests until rulesets load; a ruleset that never finishes must not stall pages.
const LOAD_HOLD_LIMIT_MS = 5_000

export class DnrRuleHold {
  private holdId = 0
  private holdOutcome = { timedOut: false }
  private loadHold: Promise<void> | null = null
  startupLoad: (() => Promise<void>) | null = null

  constructor(
    private readonly session: Electron.Session,
    private readonly loads: Set<Promise<void>>
  ) {}
  arm(startupLoad: () => Promise<void>) {
    this.startupLoad = startupLoad
    // Why: a hold built before a reattach waits on the old loads, so later requests get a new one.
    this.loadHold = null
  }

  /** Requests made while rules load wait for them (bounded); null when nothing is loading. */
  whenLoaded(requestId?: number): Promise<void> | null {
    const startup = this.startupLoad
    if (this.loads.size === 0 && !startup) {
      if (requestId !== undefined) {
        requestTiming(this.session, requestId, 'dnr.ready')
      }
      return null
    }
    const reuse = !!this.loadHold
    if (!this.loadHold) {
      this.holdId++
      const outcome = { timedOut: false }
      this.holdOutcome = outcome
      const hold = Promise.race([
        // Why rules after startup: extensions loaded meanwhile add their own rule loads.
        Promise.resolve(startup?.()).then(() => Promise.all(this.loads).then(() => undefined)),
        new Promise<void>((resolve) =>
          setTimeout(() => {
            outcome.timedOut = true
            resolve()
          }, LOAD_HOLD_LIMIT_MS)
        )
      ])
      this.loadHold = hold
      void hold.then(() => {
        // A reattach may have re-armed the hold meanwhile; that one stays.
        if (this.startupLoad === startup) {
          this.startupLoad = null
        }
        if (this.loadHold === hold) {
          this.loadHold = null
        }
      })
    }
    if (requestId !== undefined) {
      const { holdId, holdOutcome, session } = this
      requestTiming(session, requestId, 'dnr.wait', holdId)
      requestTiming(session, requestId, reuse ? 'dnr.reuse' : 'dnr.new', holdId)
      void this.loadHold.then(
        () =>
          requestTiming(
            session,
            requestId,
            holdOutcome.timedOut ? 'dnr.timeout' : 'dnr.ready',
            holdId
          ),
        () => requestTiming(session, requestId, 'dnr.failed', holdId)
      )
    }
    return this.loadHold
  }
}
