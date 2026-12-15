import { startSpan } from '../../../observability/tracer'

let sequence = 0
const profiles = new WeakMap<Electron.Session, number>()
const requests = new WeakMap<Electron.Session, Map<number, NavigationTiming>>()
type NavigationTiming = {
  navigationId: number
  started: number
  requestId: number | null
  profileGeneration: number
  sent: boolean
}

export function advanceRuleGeneration(session: Electron.Session) {
  profiles.set(session, (profiles.get(session) ?? 0) + 1)
}

function log(timing: NavigationTiming, phase: string, holdId = 0) {
  const { navigationId, requestId, profileGeneration, started } = timing
  const attributes = {
    navigationId,
    requestId: requestId ?? -1,
    profileGeneration,
    holdId,
    phase,
    elapsedMs: Math.round((performance.now() - started) * 100) / 100
  }
  startSpan('browser.navigationTiming', { attributes }).end()
  if (process.env.ORCA_BROWSER_NAVIGATION_TIMING === '1') {
    console.info('[browser-navigation]', JSON.stringify(attributes))
  }
}

export function navigationTiming(session: Electron.Session, started: number) {
  const timing: NavigationTiming = {
    navigationId: ++sequence,
    started,
    requestId: null,
    profileGeneration: profiles.get(session) ?? 0,
    sent: false
  }
  const active = requests.get(session) ?? new Map<number, NavigationTiming>()
  requests.set(session, active)
  function release() {
    if (timing.requestId !== null && active.get(timing.requestId) === timing) {
      active.delete(timing.requestId)
    }
  }
  return {
    before(id: number) {
      release()
      timing.requestId = id
      timing.profileGeneration = profiles.get(session) ?? 0
      active.set(id, timing)
      log(timing, 'onBeforeRequest')
    },
    headers() {
      if (!timing.sent) {
        log(timing, 'onBeforeSendHeaders')
      }
      timing.sent = true
    },
    end(outcome: string) {
      log(timing, outcome === 'committed' ? outcome : `cancel:${outcome}`)
      release()
    }
  }
}

export function requestTiming(session: Electron.Session, id: number, phase: string, holdId = 0) {
  const timing = requests.get(session)?.get(id)
  if (timing) {
    log(timing, phase, holdId)
  }
}
