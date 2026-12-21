import { byRecentWorkActivity } from '../../../src/shared/work-items/work-board-session'
import { buildDailyBrief } from '../../../src/shared/work-items/daily-brief'
import { isHistory } from './work-board-model'
import { createContext, useContext, useMemo, useState } from 'react'
import {
  releaseCalendarDay,
  normalizeVersionKey,
  workVersionOptions,
  releaseCountdown,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import {
  workPrUrls,
  workPrStatus,
  type WorkPrStatus,
  type WorkPrStatuses
} from '../../../src/shared/work-items/pr-status'
import { workBoardGroup } from '../../../src/shared/work-items/work-board-decisions'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'

export const ReleaseManagement = createContext(true)
export function useReleaseEnabled() {
  return useContext(ReleaseManagement)
}

export function useBoardFilters() {
  const releaseEnabled = useReleaseEnabled()
  const [version, setVersion] = useState<string | null>(null)
  const [agenda, setAgenda] = useState<'brief' | 'calendar' | 'docs' | 'prs' | null>(null)
  if (!releaseEnabled && version !== null) {
    setVersion(null)
  }
  if (!releaseEnabled && agenda === 'calendar') {
    setAgenda(null)
  }
  return { version, setVersion, agenda, setAgenda }
}

export function itemPrs(
  item: MobileWorkBoardItem,
  statuses: WorkPrStatuses,
  registeredOnly = false
) {
  return (registeredOnly ? (item.deliverySummary?.prUrls ?? []) : workPrUrls(item)).flatMap(
    (url) => {
      const pr = workPrStatus(url, statuses)
      return pr ? [{ url, pr }] : []
    }
  )
}
export function needsDecision(item: MobileWorkBoardItem, statuses: WorkPrStatuses) {
  return workBoardGroup(item, statuses) === 'in_review'
}
export function searchBoardItems(
  items: readonly MobileWorkBoardItem[],
  query: string,
  releaseEnabled = true
) {
  const needle = query.trim().toLowerCase()
  const versionQuery = releaseEnabled && normalizeVersionKey(needle, true)
  return items.filter(
    (i) =>
      (versionQuery && normalizeVersionKey(i.group ?? '') === versionQuery) ||
      [i.title, i.identifier, releaseEnabled ? i.group : null, i.liveSummary, ...i.repos]
        .join(' ')
        .toLowerCase()
        .includes(needle)
  )
}
export function boardVersions(
  items: readonly MobileWorkBoardItem[],
  scheduled: ReleaseVersionEntry[]
) {
  return workVersionOptions(
    items.map((i) => i.group),
    scheduled
  )
}
export function milestoneLabels(t: Translate) {
  return {
    qa: t('workBoard.calendar.qa', 'QA'),
    freeze: t('workBoard.calendar.freeze', 'Code freeze'),
    release: t('workBoard.calendar.release', 'Release')
  }
}
export function versionLabel(v: ReleaseVersionEntry, today: string, t: Translate) {
  const next = releaseCountdown(v, today)
  if (!next?.milestone) {
    return v.label
  }
  return (
    v.label +
    ' · ' +
    t('workBoard.calendar.inDays', '{{milestone}} in {{days}} days', {
      milestone: milestoneLabels(t)[next.milestone],
      days: next.days
    })
  )
}
export const EMPTY_PR_STATUSES: WorkPrStatuses = {}

export function prStatusLabel(pr: WorkPrStatus, t: Translate) {
  if (pr.error) {
    return pr.error
  }
  const state = {
    OPEN: t('hostScreen.workspaceDetailsSheet.prOpen', 'Open'),
    MERGED: t('hostScreen.workspaceDetailsSheet.merged', 'Merged'),
    CLOSED: t('hostScreen.workspaceDetailsSheet.closed', 'Closed')
  }
  const ci = {
    passing: t('workBoard.sentinel.ciPassing', 'CI passed'),
    failing: t('workBoard.sentinel.ciFailed', 'CI failed'),
    pending: t('workBoard.sentinel.ciPending', 'CI running'),
    none: t('pullRequest.gates.noChecks', 'No checks')
  }
  const review = {
    approved: t('pullRequest.reviewersSection.approved', 'Approved'),
    changes_requested: t('workBoard.sentinel.reviewChanges', 'Review changes requested'),
    commented: t('pullRequest.reviewersSection.commented', 'Commented'),
    pending: t('workBoard.delivery.pending', 'Pending review')
  }
  return [state[pr.state], ci[pr.ciState], review[pr.reviewState]].join(' · ')
}

export function usePinnedCollapse(
  stored: boolean | undefined,
  save: (collapsed: boolean) => Promise<void>,
  setError: (message: string) => void,
  disconnected?: boolean
) {
  const [local, setLocal] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  // 写入确认和查询缓存通知可能分两次渲染，只有快照追上后才撤下乐观值。
  if (!saving && local !== null && local === stored) {
    setLocal(null)
  }
  const pinnedCollapsed = local ?? stored ?? false
  async function toggle() {
    const next = !pinnedCollapsed
    setLocal(next)
    if (stored === undefined) {
      return
    }
    setSaving(true)
    setError('')
    try {
      await save(next)
    } catch (error) {
      setLocal(null)
      setError(String(error))
    } finally {
      setSaving(false)
    }
  }
  return { pinnedCollapsed, togglePinned: saving || disconnected ? undefined : toggle }
}

export type CockpitGroup = 'history' | 'pinned' | 'todo' | 'in_progress' | 'in_review' | 'pending'
export type CockpitEntry =
  | { group: CockpitGroup; count: number }
  | MobileWorkBoardItem
  | { tiles: MobileWorkBoardItem[] }
export function pinnedEntries(items: MobileWorkBoardItem[], collapsed: boolean): CockpitEntry[] {
  if (!items.length) {
    return []
  }
  const entries: CockpitEntry[] = [{ group: 'pinned', count: items.length }]
  if (!collapsed) {
    for (let i = 0; i < items.length; i += 2) {
      entries.push({ tiles: items.slice(i, i + 2) })
    }
  }
  return entries
}

export function cockpitEntries(
  pinned: MobileWorkBoardItem[],
  pinnedCollapsed: boolean,
  regular: MobileWorkBoardItem[],
  prStatuses: WorkPrStatuses,
  decisionsOnly: boolean
) {
  const entries = pinnedEntries(
    decisionsOnly ? pinned.filter((i) => needsDecision(i, prStatuses)) : pinned,
    pinnedCollapsed
  )
  for (const group of ['in_review', 'in_progress', 'todo', 'pending'] as const) {
    const rows = regular.filter(
      (i) => (!decisionsOnly || group === 'in_review') && workBoardGroup(i, prStatuses) === group
    )
    if (rows.length) {
      entries.push({ group, count: rows.length }, ...rows)
    }
  }
  return entries
}

export function sourceWarning(health: MobileWorkBoardProps['sourceHealth']) {
  return Object.entries(health ?? {})
    .filter(([, s]) => s.status === 'error')
    .map(([name, s]) =>
      [name, s.lastError, s.lastSuccessAt && new Date(s.lastSuccessAt).toLocaleString()]
        .filter(Boolean)
        .join(' · ')
    )
    .join('\n')
}

export function briefItem(i: MobileWorkBoardItem) {
  return {
    ...i,
    status: i.originalStatus ?? i.status,
    display: { status: i.status },
    groupName: i.group,
    deliverySummary: i.deliverySummary ?? null,
    workflowStages: i.workflowStages ?? {},
    workflowPreset: i.workflowPreset ?? 'standard'
  }
}

export function useMobileCockpit({
  items: allItems,
  calendar,
  prStatuses,
  docWatch,
  dataReviewAcks,
  dataReviewDispatches,
  scheduleUnreadCount,
  query,
  pins,
  version,
  decisionsOnly,
  pinnedCollapsed,
  history
}: Pick<
  MobileWorkBoardProps,
  'items' | 'calendar' | 'docWatch' | 'dataReviewAcks' | 'dataReviewDispatches'
> & {
  prStatuses: WorkPrStatuses
  scheduleUnreadCount: number
  query: string
  pins: readonly string[]
  version: string | null
  decisionsOnly: boolean
  pinnedCollapsed: boolean
  history: boolean
}) {
  const releaseEnabled = useReleaseEnabled()
  const today = releaseCalendarDay()
  const versionOptions = useMemo(
    () => (releaseEnabled ? boardVersions(allItems, calendar?.versions ?? []) : []),
    [allItems, calendar?.versions, releaseEnabled]
  )
  const brief = useMemo(
    () =>
      buildDailyBrief({
        items: allItems.map(briefItem),
        pinnedIds: pins,
        calendar,
        prStatuses,
        docWatch,
        dataReviewAcks,
        dataReviewDispatches,
        today,
        scheduleUnreadCount
      }),
    [
      allItems,
      pins,
      calendar,
      prStatuses,
      docWatch,
      dataReviewAcks,
      dataReviewDispatches,
      today,
      scheduleUnreadCount
    ]
  )
  const matches = useMemo(
    () => searchBoardItems(allItems, query, releaseEnabled),
    [allItems, query, releaseEnabled]
  )
  const { entries, filteredDecisionsCount, historyCount } = useMemo(() => {
    const matching = matches.filter((i) => !isHistory(i))
    const pinned = pins.flatMap((id) => matching.find((i) => i.id === id) ?? [])
    const inVersion = (i: MobileWorkBoardItem) =>
      !version || normalizeVersionKey(i.group ?? '') === version
    const regular = matching.filter(
      (i) => !pins.includes(i.id) && (inVersion(i) || (decisionsOnly && i.waitingPrompts?.length))
    )
    const filteredDecisionsCount = matching.filter(
      (i) =>
        (pins.includes(i.id) || i.waitingPrompts?.length || inVersion(i)) &&
        needsDecision(i, prStatuses)
    ).length
    const entries = cockpitEntries(pinned, pinnedCollapsed, regular, prStatuses, decisionsOnly)
    const past = matches.filter((i) => isHistory(i) && inVersion(i))
    if (history && past.length) {
      entries.push({ group: 'history', count: past.length }, ...past.sort(byRecentWorkActivity))
    }
    return { entries, filteredDecisionsCount, historyCount: past.length }
  }, [matches, pins, version, decisionsOnly, pinnedCollapsed, prStatuses, history])
  return { today, versionOptions, brief, entries, filteredDecisionsCount, historyCount }
}
