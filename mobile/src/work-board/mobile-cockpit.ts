import { useState } from 'react'
import {
  compareReleaseVersions,
  normalizeVersionKey,
  releaseCountdown,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import {
  workPrStatus,
  type WorkPrStatus,
  type WorkPrStatuses
} from '../../../src/shared/work-items/pr-status'
import { needsWorkDecision } from '../../../src/shared/work-items/work-board-decisions'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileWorkBoardItem } from './work-board-model'

export function itemPrs(item: MobileWorkBoardItem, statuses: WorkPrStatuses) {
  return (item.deliverySummary?.prUrls ?? []).flatMap((url) => {
    const pr = workPrStatus(url, statuses)
    return pr ? [{ url, pr }] : []
  })
}
export function needsDecision(item: MobileWorkBoardItem, statuses: WorkPrStatuses) {
  return (
    needsWorkDecision(item) ||
    item.hasPendingQuestions ||
    itemPrs(item, statuses).some(({ pr }) => pr.needsAttention)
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
export function resultSignature(item: MobileWorkBoardItem) {
  return JSON.stringify([item.liveSummary ?? '', item.deliverySummary?.updatedAt ?? ''])
}

export const EMPTY_PR_STATUSES: WorkPrStatuses = {}
function stored(key: string): unknown {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
export function readReceipts(): Record<string, string> {
  const state = stored('mobileWorkBoard.readResults')
  return state && typeof state === 'object'
    ? Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v === 'string'))
    : {}
}
export function saveStored(key: string, value: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    /* 存储不可用时本次会话仍可操作。 */
  }
}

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

const collapsedPinHosts = new Set<string>()

export function usePinnedCollapse(hostId: string) {
  const [pinnedCollapsed, setPinnedCollapsed] = useState(() => collapsedPinHosts.has(hostId))
  function togglePinned() {
    if (pinnedCollapsed) {
      collapsedPinHosts.delete(hostId)
    } else {
      collapsedPinHosts.add(hostId)
    }
    setPinnedCollapsed(!pinnedCollapsed)
  }
  return { pinnedCollapsed, togglePinned }
}
