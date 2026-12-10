import type { ReleaseVersionEntry } from './release-calendar'

export const DATA_REVIEW_TITLE_SUFFIX = ' 版本上线数据复盘'

export function isPostReleaseDataReviewWork(item: { title?: string | null }): boolean {
  return item.title?.endsWith(DATA_REVIEW_TITLE_SUFFIX) ?? false
}

export type ReviewWindow = 't3' | 't7'
export type DataReviewAcks = Record<string, Partial<Record<ReviewWindow, string>>>

export function daysSinceRelease(releaseDate: string | undefined, today: string) {
  return releaseDate ? (Date.parse(today) - Date.parse(releaseDate)) / 86_400_000 : Number.NaN
}

export function pendingDataReviews(
  versions: ReleaseVersionEntry[],
  acks: DataReviewAcks,
  today: string
) {
  return versions.flatMap(({ version, label, releaseDate }) => {
    const days = daysSinceRelease(releaseDate, today)
    const ack = acks[version]
    if (!(days >= 3 && days <= 30) || ack?.t7) {
      return []
    }
    const window: ReviewWindow = days >= 7 ? 't7' : 't3'
    return ack?.[window] ? [] : [{ version, label, days, window }]
  })
}
