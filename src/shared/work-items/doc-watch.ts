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
import type { DocWatchEntry, DocWatchSnapshot } from './doc-watch-model'
export function workDocEntries(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return item.status === 'done' || item.status === 'canceled'
    ? []
    : (watch?.entries.filter((e) => e.workId === item.id && !e.unsupported) ?? [])
}
export function workDocUpdates(item: { id: string; status: string }, watch?: DocWatchSnapshot) {
  return workDocEntries(item, watch).filter((e) => e.hasUpdate && !e.muted)
}

export function docWatchAckParams(entry: DocWatchEntry) {
  return {
    workId: entry.workId,
    url: entry.url,
    expectedVersion: entry.latest?.version ?? null,
    expectedComments: entry.latest?.comments ?? null
  }
}

// 指令已送达。单条同步失败不能中断后续条目，也不能让调用方重发指令。
export async function acknowledgeReviewedDocs(
  updates: DocWatchEntry[],
  ack: (
    params: ReturnType<typeof docWatchAckParams>
  ) => Promise<{ stale: boolean; snapshot: DocWatchSnapshot }>
) {
  let stale = false
  let ackFailed = false
  let docWatch: DocWatchSnapshot | undefined
  for (const entry of updates) {
    try {
      const result = await ack(docWatchAckParams(entry))
      stale ||= result.stale
      docWatch = result.snapshot
    } catch (error) {
      console.warn('[work-board] 核对指令已发送，资料同步失败', error)
      ackFailed = true
      docWatch = undefined
    }
  }
  return { stale, ackFailed, docWatch }
}
