export * from './doc-watch-model'
export { extractWatchableWorkDocs } from './quick-intake'
import type { DocWatchSnapshot } from './doc-watch-model'
export function workDocEntries(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return item.status === 'done' || item.status === 'canceled'
    ? []
    : (watch?.entries.filter((e) => e.workId === item.id && !e.unsupported) ?? [])
}
export function workDocUpdates(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return workDocEntries(item, watch).filter((e) => e.hasUpdate && !e.muted)
}
