import type { HostCatalogEntry } from '../host-catalog/host-profile'

type Decision = 'pending' | 'entered_host' | 'stay_home'
let decision: Decision = 'pending'
const pendingIntents = new Set(['notification', 'link'])
const listeners = new Set<() => void>()
export function watchEntry(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function entryState() {
  return pendingIntents.size && decision === 'pending' ? 'arbitrating' : decision
}
function publish() {
  listeners.forEach((notify) => notify())
}
export function stayHome() {
  if (decision !== 'stay_home') {
    decision = 'stay_home'
    publish()
  }
}
export function settleIntent(intent: 'notification' | 'link') {
  if (pendingIntents.delete(intent)) {
    publish()
  }
}

// 先消费决定再 push，首页留在栈里，返回时不再根据主机数量改道。
export function decideEntry(hosts: readonly Pick<HostCatalogEntry, 'id' | 'credentialStatus'>[]) {
  if (entryState() !== 'pending') {
    return
  }
  const host = hosts.length === 1 ? hosts[0] : undefined
  if (!host || host.credentialStatus !== 'ready') {
    stayHome()
    return
  }
  decision = 'entered_host'
  publish()
  return host.id
}
