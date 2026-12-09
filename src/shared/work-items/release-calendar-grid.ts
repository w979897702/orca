import {
  compareCalendarEvents,
  normalizeVersionKey,
  releaseMilestones,
  type ReleaseCalendarEvent,
  type ReleaseMilestone,
  type ReleaseVersionEntry
} from './release-calendar'

const dayMs = 86_400_000

function milestoneKey(version: string, milestone: ReleaseMilestone, date: string) {
  return `${version}:${milestone}:${date}`
}

export function mergeCalendarMonthEvents(
  feishuEvents: ReleaseCalendarEvent[],
  manualVersions: ReleaseVersionEntry[],
  milestoneLabels: Record<ReleaseMilestone, string>
) {
  const events = [...feishuEvents]
  const scheduled = new Set<string>()
  for (const { version, milestone, startDate } of events) {
    if (version && milestone) {
      scheduled.add(milestoneKey(version, milestone, startDate))
    }
  }
  for (const entry of manualVersions) {
    const version = normalizeVersionKey(entry.version)
    if (!version) {
      continue
    }
    for (const milestone of releaseMilestones) {
      const date = entry[`${milestone}Date`]
      if (!date) {
        continue
      }
      const key = milestoneKey(version, milestone, date)
      if (!scheduled.has(key)) {
        events.push({
          id: `manual:${key}`,
          version,
          milestone,
          title: `${entry.label} ${milestoneLabels[milestone]}`,
          startDate: date,
          endDate: date,
          source: 'manual'
        })
        scheduled.add(key)
      }
    }
  }
  return events.sort(compareCalendarEvents)
}

export function shiftMonthKey(monthKey: string, delta: number) {
  const month = new Date(`${monthKey}-01T00:00:00Z`)
  month.setUTCMonth(month.getUTCMonth() + delta)
  return month.toISOString().slice(0, 7)
}

export function buildReleaseMonthGrid(
  monthKey: string,
  events: ReleaseCalendarEvent[],
  today: string
) {
  const first = new Date(`${monthKey}-01T00:00:00Z`)
  const firstMonday = first.getTime() - ((first.getUTCDay() + 6) % 7) * dayMs
  const nextMonth = Date.parse(`${shiftMonthKey(monthKey, 1)}-01`)
  const weeks = Math.max(5, Math.ceil((nextMonth - firstMonday) / (7 * dayMs)))
  const ordered = [...events].sort(compareCalendarEvents)
  return Array.from({ length: weeks }, (_, week) => {
    const monday = firstMonday + week * 7 * dayMs
    const days = Array.from({ length: 7 }, (_, col) => {
      const day = new Date(monday + col * dayMs)
      const date = day.toISOString().slice(0, 10)
      return {
        date,
        dayNum: day.getUTCDate(),
        inMonth: date.startsWith(monthKey),
        isToday: date === today
      }
    })
    const occupiedUntil: number[] = []
    const segments = ordered
      .filter((event) => event.startDate <= days[6].date && event.endDate >= days[0].date)
      .map((event) => {
        const startCol = Math.max(1, 1 + (Date.parse(event.startDate) - monday) / dayMs)
        const endCol = Math.min(7, 1 + (Date.parse(event.endDate) - monday) / dayMs)
        const free = occupiedUntil.findIndex((end) => end < startCol)
        const lane = free === -1 ? occupiedUntil.length : free
        occupiedUntil[lane] = endCol
        return {
          event,
          startCol,
          endCol,
          lane,
          isStart: event.startDate === days[startCol - 1].date,
          isEnd: event.endDate === days[endCol - 1].date
        }
      })
    return { days, segments }
  })
}
