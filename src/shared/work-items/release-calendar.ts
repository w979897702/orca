export const releaseMilestones = ['qa', 'freeze', 'release'] as const
export type ReleaseMilestone = (typeof releaseMilestones)[number]
export type ReleaseDates = Partial<Record<`${ReleaseMilestone}Date`, string>>
export type ReleaseCalendarEvent = {
  id: string
  title: string
  startDate: string
  endDate: string
  version?: string
  milestone?: ReleaseMilestone
  source: 'feishu' | 'manual'
}
export type ReleaseVersionEntry = ReleaseDates & {
  version: string
  label: string
  source: 'feishu' | 'manual' | 'merged'
}
export type ReleaseCalendarHealth = {
  status: 'unconfigured' | 'ready' | 'missing_scope' | 'needs_auth' | 'unavailable' | 'error'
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
  events?: ReleaseCalendarEvent[]
}

export function isUnavailableEmptyCalendar(state: {
  calendarId?: string
  versions?: unknown[]
  health?: { status: string }
}) {
  return state.health?.status === 'unavailable' && !state.calendarId && !state.versions?.length
}

const versionPattern = /(?:release\/)?v?(\d+(?:\.\d+)+|\d{3})(?![\d.])/i
const inputPattern = new RegExp(`^${versionPattern.source}$`, 'i')
const groupPattern = new RegExp(
  `^${versionPattern.source}(?=$|\\s|版本|提测|封板|封版|发版|发布|上线)`,
  'i'
)
const eventPattern = new RegExp(`(?:^|[^a-z\\d.])${versionPattern.source}(?![a-z\\d]|-\\d)`, 'i')

export function releaseVersionLabel(raw: string): string | null {
  return raw.trim().match(groupPattern)?.[1] ?? null
}

export function normalizeVersionKey(raw: string, exact = false): string | null {
  const label = exact ? raw.trim().match(inputPattern)?.[1] : releaseVersionLabel(raw)
  return label?.replaceAll('.', '') ?? null
}

export function dottedReleaseVersion(group: string, calendar: ReleaseVersionEntry[]) {
  const label = releaseVersionLabel(group)
  if (!label || label.includes('.')) {
    return label
  }
  const known = calendar.find((entry) => entry.version === label && entry.label.includes('.'))
  const dotted = known && releaseVersionLabel(known.label)
  return dotted?.includes('.') ? dotted : label.split('').join('.')
}

export function workVersionOptions(groups: (string | null)[], calendar: ReleaseVersionEntry[]) {
  const versions = new Map<string, ReleaseVersionEntry>()
  for (const entry of calendar) {
    const label = releaseVersionLabel(entry.label)
    if (label) {
      versions.set(entry.version, { ...entry, label })
    }
  }
  for (const group of groups) {
    const label = releaseVersionLabel(group ?? '')
    if (!label) {
      continue
    }
    const version = label.replaceAll('.', '')
    if (!versions.has(version)) {
      versions.set(version, { version, label, source: 'manual' })
    }
  }
  return [...versions.values()].sort(compareReleaseVersions)
}

export function workVersionLabel(group: string | null, options: ReleaseVersionEntry[]) {
  const label = releaseVersionLabel(group ?? '')
  if (!label) {
    return null
  }
  const key = label.replaceAll('.', '')
  return options.find((v) => v.version === key)?.label ?? label
}

// 历史名称可带说明，新输入必须是完整版本号。空字符串表示清空，undefined 表示格式错误。
export function parseWorkVersionInput(input: string, options: ReleaseVersionEntry[]) {
  const value = input.trim()
  if (!value) {
    return null
  }
  return inputPattern.test(value) ? workVersionLabel(value, options) : undefined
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

type FeishuTime = { date?: string; timestamp?: string | number }
type FeishuEvent = {
  event_id?: string
  summary?: string
  status?: string
  start_time?: FeishuTime
  end_time?: FeishuTime
}
export function releaseEventVersionLabel(title: string) {
  // 标题中的日期、时间和 Work 编号不能抢先匹配成版本号。
  const versionText = title.replace(
    /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/]\d{1,2})\b|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?|\b\d{1,2}:\d{2}(?::\d{2})?\b|\bWORK-\d+\b/gi,
    ' '
  )
  return versionText.match(eventPattern)?.[1]
}

function eventMilestone(title: string): ReleaseMilestone | undefined {
  return /封板|封版|(?:^|[^a-z])(?:code[_ -])?freeze(?![a-z])/i.test(title)
    ? 'freeze'
    : /提测|回归|验收|(?:^|[^a-z])qa(?![a-z])/i.test(title)
      ? 'qa'
      : /发版|发布|上线|(?:^|[^a-z])release(?![a-z/])/i.test(title)
        ? 'release'
        : undefined
}

function isCalendarDate(value?: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }
  const day = new Date(value)
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value)
}

function timestampDate(seconds?: string | number) {
  if (seconds === undefined || !/^-?\d+$/.test(String(seconds))) {
    return undefined
  }
  const date = new Date(Number(seconds) * 1000)
  return Number.isFinite(date.getTime()) ? date : undefined
}

function eventStartDate(time?: FeishuTime) {
  if (time?.date) {
    return isCalendarDate(time.date) ? time.date : undefined
  }
  const start = timestampDate(time?.timestamp)
  return start && releaseCalendarDay(start)
}

function canceled(event: FeishuEvent) {
  return event.status === 'canceled' || event.status === 'cancelled'
}

export function parseReleaseEvent(event: FeishuEvent): ReleaseVersionEntry | null {
  const title = event.summary ?? ''
  const label = releaseEventVersionLabel(title)
  const milestone = eventMilestone(title)
  const date = eventStartDate(event.start_time)
  if (canceled(event) || !label || !milestone || !date) {
    return null
  }
  return { version: label.replaceAll('.', ''), label, [`${milestone}Date`]: date, source: 'feishu' }
}

// 同一起始日优先排跨度长的日程，以便跨周条在各周保持稳定的阅读顺序。
export function compareCalendarEvents(a: ReleaseCalendarEvent, b: ReleaseCalendarEvent) {
  return (
    a.startDate.localeCompare(b.startDate) ||
    b.endDate.localeCompare(a.endDate) ||
    a.title.localeCompare(b.title)
  )
}

export function normalizeFeishuCalendarEvents(rawEvents: FeishuEvent[]): ReleaseCalendarEvent[] {
  const events = new Map<string, ReleaseCalendarEvent>()
  for (const raw of rawEvents) {
    const startDate = eventStartDate(raw.start_time)
    if (canceled(raw) || !startDate) {
      continue
    }
    let endDate: string
    if (raw.start_time?.date) {
      const end = raw.end_time?.date
      if (!isCalendarDate(end)) {
        continue
      }
      endDate =
        end <= startDate
          ? startDate
          : new Date(Date.parse(end) - 86_400_000).toISOString().slice(0, 10)
    } else {
      const end = timestampDate(raw.end_time?.timestamp)
      if (!end) {
        continue
      }
      // 飞书时间戳精确到秒，开区间的最后一秒只在上海零点改变日期。
      const startMs = Number(raw.start_time?.timestamp) * 1000
      endDate = releaseCalendarDay(new Date(Math.max(startMs, end.getTime() - 1000)))
    }
    const title = raw.summary?.trim() ?? ''
    const id = raw.event_id || `${title}::${startDate}::${endDate}`
    if (!events.has(id)) {
      events.set(id, {
        id,
        title,
        startDate,
        endDate,
        version: releaseEventVersionLabel(title)?.replaceAll('.', ''),
        milestone: eventMilestone(title),
        source: 'feishu'
      })
    }
  }
  return [...events.values()].sort(compareCalendarEvents)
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
    const key = normalizeVersionKey(entry.label)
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
