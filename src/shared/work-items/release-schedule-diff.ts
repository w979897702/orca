import type { ScheduleRecord } from './release-schedule'
type Resource = ScheduleRecord['resources'][number]

type ScheduleChange = Pick<ScheduleRecord, 'recordId' | 'title'>
export type CurrentUser = { openId: string; userName: string }
export type ScheduleUpdate = ScheduleChange & {
  workItemId?: string
  qaDate?: { from?: string; to?: string }
  releaseDate?: { from?: string; to?: string }
  status?: { from: string; to: string }
  resources?: { from: Resource[]; to: Resource[] }
}
export type ScheduleDiff = {
  isInitial: boolean
  added: (ScheduleChange & { version: string; includesCurrentUser: boolean })[]
  versionChanged: (ScheduleChange & {
    fromVersion: string
    toVersion: string
    workItemId?: string
  })[]
  deleted?: (ScheduleChange & { workItemId?: string })[]
  updated: ScheduleUpdate[]
}

export function scheduleDiffCount(diff?: ScheduleDiff) {
  return diff
    ? diff.added.length +
        diff.versionChanged.length +
        diff.updated.length +
        (diff.deleted?.length ?? 0)
    : 0
}

export function scheduleIncludesUser(record: ScheduleRecord, user?: CurrentUser) {
  return [...record.developers, ...record.owners].some(
    (p) => (user?.openId && p.id === user.openId) || (user?.userName && p.name === user.userName)
  )
}

function resourceUrls(resources: Resource[]) {
  return JSON.stringify(resources.map((r) => r.url).sort())
}

export function computeScheduleDiff(
  previousRecords: ScheduleRecord[] | null | undefined,
  nextRecords: ScheduleRecord[],
  importedByRecordId: Record<string, string>,
  user?: CurrentUser
): ScheduleDiff {
  const diff: ScheduleDiff = {
    isInitial: previousRecords == null,
    added: [],
    versionChanged: [],
    updated: []
  }
  if (!previousRecords) {
    return diff
  }
  const previous = new Map(previousRecords.map((r) => [r.recordId, r]))
  for (const next of nextRecords) {
    const { recordId, title, version } = next
    const before = previous.get(recordId)
    if (!before) {
      diff.added.push({
        recordId,
        title,
        version,
        includesCurrentUser: scheduleIncludesUser(next, user)
      })
      continue
    }
    const workItemId = importedByRecordId[recordId]
    if (before.version !== version) {
      diff.versionChanged.push({
        recordId,
        title,
        fromVersion: before.version,
        toVersion: version,
        workItemId
      })
    }
    const update: ScheduleUpdate = { recordId, title, workItemId }
    if (workItemId && before.status !== next.status) {
      update.status = { from: before.status, to: next.status }
    }
    if (workItemId && resourceUrls(before.resources) !== resourceUrls(next.resources)) {
      update.resources = { from: before.resources, to: next.resources }
    }
    for (const field of ['qaDate', 'releaseDate'] as const) {
      if (before[field] !== next[field]) {
        update[field] = { from: before[field], to: next[field] }
      }
    }
    if (update.status || update.resources || update.qaDate || update.releaseDate) {
      diff.updated.push(update)
    }
  }
  const nextIds = new Set(nextRecords.map((r) => r.recordId))
  for (const { recordId, title } of previousRecords) {
    if (!nextIds.has(recordId)) {
      ;(diff.deleted ??= []).push({ recordId, title, workItemId: importedByRecordId[recordId] })
    }
  }
  return diff
}

// 按最近一次已读时的值合并提醒，同一字段改回原值时撤销提醒。
export function mergeUnreadScheduleDiff(
  unread: ScheduleDiff | undefined,
  delta: ScheduleDiff,
  records: ScheduleRecord[],
  links: Record<string, string>,
  user?: CurrentUser
): ScheduleDiff {
  if (!unread || delta.isInitial) {
    return delta
  }
  const added = new Set([...unread.added, ...delta.added].map((r) => r.recordId))
  const moves = new Map(
    [...delta.versionChanged, ...unread.versionChanged].map((r) => [r.recordId, r.fromVersion])
  )
  const updates = new Map(unread.updated.map((r) => [r.recordId, r]))
  for (const row of delta.updated) {
    const prior = updates.get(row.recordId)
    updates.set(
      row.recordId,
      prior && prior.workItemId === row.workItemId
        ? {
            ...row,
            qaDate: prior.qaDate ?? row.qaDate,
            releaseDate: prior.releaseDate ?? row.releaseDate,
            status: prior.status ?? row.status,
            resources: prior.resources ?? row.resources
          }
        : row
    )
  }
  const result: ScheduleDiff = { isInitial: false, added: [], versionChanged: [], updated: [] }
  const present = new Set(records.map((r) => r.recordId))
  const removed = new Set(unread.deleted?.map((r) => r.recordId))
  for (const row of [...(unread.deleted ?? []), ...(delta.deleted ?? [])]) {
    if (!present.has(row.recordId) && !added.has(row.recordId)) {
      ;(result.deleted ??= []).push(row)
    }
  }
  for (const record of records) {
    const { recordId, title, version } = record
    const workItemId = links[recordId]
    if (added.has(recordId) && !removed.has(recordId)) {
      result.added.push({
        recordId,
        title,
        version,
        includesCurrentUser: scheduleIncludesUser(record, user)
      })
    }
    const fromVersion = moves.get(recordId)
    if (fromVersion !== undefined && fromVersion !== version) {
      result.versionChanged.push({ recordId, title, fromVersion, toVersion: version, workItemId })
    }
    const prior = updates.get(recordId)
    if (prior && prior.workItemId === workItemId) {
      const update: ScheduleUpdate = { recordId, title, workItemId }
      if (prior.status && prior.status.from !== record.status) {
        update.status = { from: prior.status.from, to: record.status }
      }
      if (
        prior.resources &&
        resourceUrls(prior.resources.from) !== resourceUrls(record.resources)
      ) {
        update.resources = { from: prior.resources.from, to: record.resources }
      }
      for (const field of ['qaDate', 'releaseDate'] as const) {
        if (prior[field] && prior[field].from !== record[field]) {
          update[field] = { from: prior[field].from, to: record[field] }
        }
      }
      if (update.status || update.resources || update.qaDate || update.releaseDate) {
        result.updated.push(update)
      }
    }
  }
  return result
}
