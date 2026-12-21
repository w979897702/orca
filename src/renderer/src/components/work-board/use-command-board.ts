import { releaseCalendarDay } from '../../../../shared/work-items/release-calendar'
import { buildDailyBrief } from '../../../../shared/work-items/daily-brief'
import {
  commandOverview,
  filterCommandItems,
  visibleCommandItems
} from './work-board-command-items'
import { useMemo, useState } from 'react'
import { boardVersions } from './work-board-release-calendar'
import type { BoardData } from './use-work-board-data'
import type { useBoardNavigation } from './use-work-board-workspace'
import type { Item } from './work-board-rpc'

const emptyItems: Item[] = []
export function useCommandBoard(
  data: BoardData | undefined,
  calendar: Parameters<typeof boardVersions>[1],
  schedule: Parameters<typeof buildDailyBrief>[0]['schedule'],
  navigation: ReturnType<typeof useBoardNavigation>,
  pinnedIds: string[],
  pinnedCollapsed: boolean
) {
  const { query, versionFilter, decisionsOnly, selectedId, history } = navigation
  const items = data?.snapshot.items ?? emptyItems
  const { waitingRows, decisionCount } = useMemo(
    () => commandOverview(items, pinnedIds, data?.prs ?? {}),
    [items, pinnedIds, data?.prs]
  )
  const releaseEnabled = data?.settings.releaseManagementEnabled ?? true
  const today = releaseCalendarDay()
  const dataReviewDispatches = data?.snapshot.dataReviewDispatches
  const dataReviewAcks = data?.snapshot.dataReviewAcks
  const brief = useMemo(
    () =>
      buildDailyBrief({
        items,
        pinnedIds,
        docWatch: data?.docWatch,
        calendar,
        dataReviewDispatches,
        dataReviewAcks,
        prStatuses: data?.prs ?? {},
        schedule,
        scheduleUnreadCount: releaseEnabled ? undefined : 0,
        today
      }),
    [
      items,
      pinnedIds,
      data?.docWatch,
      data?.prs,
      dataReviewDispatches,
      dataReviewAcks,
      calendar,
      schedule,
      releaseEnabled,
      today
    ]
  )
  const versions = useMemo(
    () => (releaseEnabled ? boardVersions(items, calendar) : []),
    [releaseEnabled, items, calendar]
  )
  const version = versions.some((v) => v.version === versionFilter) ? versionFilter : null
  const { needle, matching, groups, decisions } = useMemo(
    () =>
      filterCommandItems(
        items,
        query,
        version,
        data?.prs ?? {},
        pinnedIds,
        decisionsOnly,
        releaseEnabled
      ),
    [items, query, version, data?.prs, pinnedIds, decisionsOnly, releaseEnabled]
  )
  const visible = useMemo(
    () => visibleCommandItems(groups, decisionsOnly, history, pinnedCollapsed),
    [groups, decisionsOnly, history, pinnedCollapsed]
  )
  // 跨版本查看资料时临时切换右侧 Work，左栏继续使用原筛选与列表。
  const [preview, setPreview] = useState<{
    id: string
    previous?: string
    query: string
    version: string | null
    decisionsOnly: boolean
  }>()
  const previewItem =
    preview &&
    preview.id === selectedId &&
    preview.version === version &&
    preview.query === query &&
    preview.decisionsOnly === decisionsOnly
      ? items.find((row) => row.id === preview.id && !row.summaryOnly)
      : undefined
  if (preview && !previewItem) {
    setPreview(undefined)
  }
  const selected =
    previewItem ??
    groups.pinned.find((row) => row.id === selectedId) ??
    visible.find((row) => row.id === selectedId) ??
    visible[0]
  const item = selected?.summaryOnly ? undefined : selected
  return {
    items,
    openDocument(id: string) {
      if (id !== selectedId) {
        setPreview({ id, previous: preview?.previous ?? selectedId, query, version, decisionsOnly })
        navigation.select(id)
      }
    },
    closeDocument: previewItem
      ? () => {
          setPreview(undefined)
          navigation.select(preview?.previous)
        }
      : undefined,
    waitingRows,
    decisionCount,
    brief,
    versions,
    version,
    needle,
    matching,
    groups,
    decisions,
    visible,
    item
  }
}
