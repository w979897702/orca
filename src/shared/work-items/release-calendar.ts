export const releaseMilestones = ['qa', 'freeze', 'release'] as const
export type ReleaseMilestone = (typeof releaseMilestones)[number]
export type ReleaseDates = Partial<Record<`${ReleaseMilestone}Date`, string>>
export type ReleaseVersionEntry = ReleaseDates & {
  version: string
  label: string
  source: 'feishu' | 'manual' | 'merged'
}
export type ReleaseCalendarHealth = {
  status: 'ready' | 'missing_scope' | 'needs_auth' | 'unavailable' | 'error'
  message?: string
  hint?: string
  fixCommand?: string
}
export type ReleaseCalendarState = {
  calendarId?: string
  calendarName?: string
  lastSyncedAt?: string
  lastAttemptedAt?: string
  calendars: { id: string; name: string }[]
  health: ReleaseCalendarHealth
  versions: ReleaseVersionEntry[]
  manualVersions: ReleaseVersionEntry[]
}

const versionPattern = /(?:release\/)?v?(\d+(?:\.\d+)+|\d{2,})(?![\d.])/i
const groupPattern = new RegExp(
  `^${versionPattern.source}(?=$|\\s|版本|提测|封板|封版|发版|发布|上线)`,
  'i'
)
const eventPattern = new RegExp(`(?:^|[^a-z\\d.])${versionPattern.source}(?![a-z\\d]|-\\d)`, 'i')

export function normalizeVersionKey(raw: string): string | null {
  return raw.trim().match(groupPattern)?.[1].replaceAll('.', '') ?? null
}

const shanghai = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})
export function releaseCalendarDay(date = new Date()): string {
  return shanghai.format(date)
}

type FeishuEvent = {
  summary?: string
  status?: string
  start_time?: { date?: string; timestamp?: string }
}
export function parseReleaseEvent(event: FeishuEvent): ReleaseVersionEntry | null {
  const title = event.summary ?? ''
  // 标题中的日期、时间和 Work 编号不能抢先匹配成版本号。
  const versionText = title.replace(
    /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}:\d{2}\b|\bWORK-\d+\b/gi,
    ' '
  )
  const label = versionText.match(eventPattern)?.[1]
  if (!label || event.status === 'cancelled' || event.status === 'canceled') {
    return null
  }
  const milestone = /封板|封版|(?:^|[^a-z])(?:code[_ -])?freeze(?![a-z])/i.test(title)
    ? 'freeze'
    : /提测|回归|验收|(?:^|[^a-z])qa(?![a-z])/i.test(title)
      ? 'qa'
      : /发版|发布|上线|(?:^|[^a-z])release(?![a-z/])/i.test(title)
        ? 'release'
        : null
  if (!milestone) {
    return null
  }
  let date = event.start_time?.date
  if (!date && event.start_time?.timestamp) {
    const start = new Date(Number(event.start_time.timestamp) * 1000)
    if (Number.isFinite(start.getTime())) {
      date = releaseCalendarDay(start)
    }
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null
  }
  return { version: label.replaceAll('.', ''), label, [`${milestone}Date`]: date, source: 'feishu' }
}

export function collectReleaseEvents(events: FeishuEvent[]): ReleaseVersionEntry[] {
  const versions = new Map<string, ReleaseVersionEntry>()
  for (const event of events) {
    const entry = parseReleaseEvent(event)
    if (!entry) {
      continue
    }
    const current = versions.get(entry.version) ?? entry
    for (const milestone of releaseMilestones) {
      const key = `${milestone}Date` as const
      // 同一节点有多次排期时取最后一天，避免重复回归覆盖最终提测日。
      if (entry[key] && entry[key] > (current[key] ?? '')) {
        current[key] = entry[key]
      }
    }
    versions.set(entry.version, current)
  }
  return [...versions.values()]
}

const versionOrder = new Intl.Collator('en', { numeric: true })
export function compareReleaseVersions(a: { version: string }, b: { version: string }) {
  return versionOrder.compare(b.version, a.version)
}

export function mergeReleaseVersions(
  feishu: ReleaseVersionEntry[],
  manual: ReleaseVersionEntry[]
): ReleaseVersionEntry[] {
  const byKey = new Map<string, ReleaseVersionEntry>()
  for (const entry of [...feishu, ...manual]) {
    const key = normalizeVersionKey(entry.version)
    if (!key) {
      continue
    }
    const previous = byKey.get(key)
    const merged = {
      ...previous,
      version: key,
      label: entry.label,
      source: previous && entry.source === 'manual' ? ('merged' as const) : entry.source
    }
    for (const milestone of releaseMilestones) {
      const date = `${milestone}Date` as const
      if (entry[date]) {
        merged[date] = entry[date]
      }
    }
    byKey.set(key, merged)
  }
  return [...byKey.values()].sort(compareReleaseVersions)
}

export function releaseCountdown(entry: ReleaseDates, today: string) {
  for (const milestone of releaseMilestones) {
    const date = entry[`${milestone}Date`]
    if (date && date >= today) {
      const days = (Date.parse(date) - Date.parse(today)) / 86_400_000
      return { milestone, days, urgency: days <= 2 ? ('urgent' as const) : ('normal' as const) }
    }
  }
  return entry.releaseDate ? { urgency: 'released' as const } : null
}
