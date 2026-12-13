import { useState } from 'react'
import {
  compareReleaseVersions,
  normalizeVersionKey,
  releaseCountdown,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import {
  workPrUrls,
  workPrStatus,
  type WorkPrStatus,
  type WorkPrStatuses
} from '../../../src/shared/work-items/pr-status'
import { needsWorkDecision } from '../../../src/shared/work-items/work-board-decisions'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'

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
  return needsWorkDecision(item) || itemPrs(item, statuses).some(({ pr }) => pr.needsAttention)
}
export function searchBoardItems(items: readonly MobileWorkBoardItem[], query: string) {
  const needle = query.trim().toLowerCase()
  return items.filter((i) =>
    [i.title, i.identifier, i.group, i.liveSummary, ...i.repos]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  )
}
export function boardVersions(
  items: readonly MobileWorkBoardItem[],
  scheduled: ReleaseVersionEntry[]
) {
  const versions = new Map(scheduled.map((v) => [v.version, v]))
  for (const item of items) {
    const version = normalizeVersionKey(item.group ?? '')
    if (version && !versions.has(version)) {
      versions.set(version, { version, label: item.group!.trim(), source: 'manual' })
    }
  }
  return [...versions.values()].sort(compareReleaseVersions)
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

export type CockpitGroup = 'pinned' | 'todo' | 'in_progress' | 'in_review' | 'pending'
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
  const entries = pinnedEntries(pinned, pinnedCollapsed)
  for (const group of ['in_review', 'in_progress', 'todo', 'pending'] as const) {
    const rows = regular.filter(
      (i) =>
        (needsDecision(i, prStatuses) ? 'in_review' : i.status) === group &&
        (!decisionsOnly || group === 'in_review')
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
