export * from './doc-watch-model'
import { extractWatchableWorkDocs } from './quick-intake'
export { extractWatchableWorkDocs }
export function docWatchControls(
  workId: string,
  watch: DocWatchSnapshot | undefined,
  description: string,
  resources?: { url: string; name: string }[]
) {
  const entries = new Map(watch?.entries.filter((e) => e.workId === workId).map((e) => [e.url, e]))
  for (const doc of extractWatchableWorkDocs(description, resources)) {
    if (!entries.has(doc.url)) {
      entries.set(doc.url, {
        ...doc,
        workId,
        checkedAt: '',
        muted: false,
        hasUpdate: false,
        reasons: []
      })
    }
  }
  return [...entries.values()]
}
import type { DocWatchSnapshot } from './doc-watch-model'
export function workDocEntries(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return item.status === 'done' || item.status === 'canceled'
    ? []
    : (watch?.entries.filter((e) => e.workId === item.id && !e.unsupported) ?? [])
}
export function workDocUpdates(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return workDocEntries(item, watch).filter((e) => e.hasUpdate && !e.muted)
}
