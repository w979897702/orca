import type { ReleaseVersionEntry } from './release-calendar'

export const DATA_REVIEW_TITLE_SUFFIX = ' 版本上线数据复盘'

export function isPostReleaseDataReviewWork(item: { title?: string | null }): boolean {
  return item.title?.endsWith(DATA_REVIEW_TITLE_SUFFIX) ?? false
}

export const reviewWindows = ['t1', 't3', 't7'] as const
export type ReviewWindow = (typeof reviewWindows)[number]

export function reviewWindowLabel(window: ReviewWindow) {
  return `T+${window.slice(1)}`
}

export function reviewWindowForDay(days: number): ReviewWindow {
  return days >= 7 ? 't7' : days >= 3 ? 't3' : 't1'
}
export type DataReviewAcks = Record<string, Partial<Record<ReviewWindow, string>>>

export type ReviewDispatch = { workId: string; dispatchedAt: string }
export type DataReviewDispatches = Record<string, Partial<Record<ReviewWindow, ReviewDispatch>>>
export function daysSinceRelease(releaseDate: string | undefined, today: string) {
  return releaseDate ? (Date.parse(today) - Date.parse(releaseDate)) / 86_400_000 : Number.NaN
}

export function pendingDataReviews(
  versions: ReleaseVersionEntry[],
  acks: DataReviewAcks,
  today: string,
  dispatched: DataReviewDispatches = {}
) {
  const pending = versions.flatMap<{
    version: string
    label: string
    days: number
    window: ReviewWindow
    dispatch?: ReviewDispatch
  }>(({ version, label, releaseDate }) => {
    const days = daysSinceRelease(releaseDate, today)
    const ack = acks[version]
    const window = reviewWindowForDay(days)
    if (
      !(days >= 1 && days <= 30) ||
      ack?.t7 ||
      (window === 't1' && ack?.t3) ||
      ack?.[window] ||
      dispatched[version]?.[window]
    ) {
      return []
    }
    return [{ version, label, days, window }]
  })
  for (const [version, windows] of Object.entries(dispatched)) {
    const entry = versions.find((v) => v.version === version)
    for (const window of reviewWindows) {
      const dispatch = windows[window]
      if (dispatch && !acks[version]?.[window]) {
        pending.push({
          version,
          label: entry?.label ?? version,
          days: daysSinceRelease(entry?.releaseDate, today),
          window,
          dispatch
        })
      }
    }
  }
  return pending
}
