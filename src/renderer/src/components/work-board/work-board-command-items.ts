import { normalizeVersionKey } from '../../../../shared/work-items/release-calendar'
import {
  byRecentWorkActivity,
  workWaitingRows
} from '../../../../shared/work-items/work-board-session'
import { workBoardGroup } from '../../../../shared/work-items/work-board-decisions'
import {
  workPrUrls,
  workPrStatus,
  type WorkPrStatuses
} from '../../../../shared/work-items/pr-status'
import type { Item } from './work-board-rpc'

export function attentionPrs(item: Item, prs: WorkPrStatuses) {
  if (['done', 'canceled'].includes(item.display?.status ?? item.status)) {
    return []
  }
  return workPrUrls(item).flatMap((raw) => {
    const pr = workPrStatus(raw, prs)
    return pr?.needsAttention ? [pr] : []
  })
}

export function commandIndicator(item: Item, _prs: WorkPrStatuses, unread: boolean) {
  const status = item.display?.status ?? item.status
  if (status === 'done' || status === 'canceled') {
    return null
  }
  if (item.display?.runningCount) {
    return 'working'
  }
  return unread ? 'attention' : null
}

export function commandNeedsDecision(item: Item, prs: WorkPrStatuses) {
  return workBoardGroup(item, prs) === 'in_review'
}

export function commandOverview(items: Item[], pinnedIds: readonly string[], prs: WorkPrStatuses) {
  const decisionCount = items.filter((row) => commandNeedsDecision(row, prs)).length
  return { waitingRows: workWaitingRows(items, pinnedIds), decisionCount }
}

export const groupOrder = ['in_review', 'in_progress', 'todo', 'pending'] as const

export function groupCommandItems(items: Item[], prs: WorkPrStatuses) {
  const groups: Record<(typeof groupOrder)[number] | 'history', Item[]> = {
    in_review: [],
    in_progress: [],
    todo: [],
    pending: [],
    history: []
  }
  for (const item of items) {
    const status = workBoardGroup(item, prs)
    if (status === 'done' || status === 'canceled') {
      groups.history.push(item)
    } else {
      groups[status].push(item)
    }
  }
  groups.history.sort(byRecentWorkActivity)
  groups.in_review.sort((a, b) => Number(!!b.waiting) - Number(!!a.waiting))
  return groups
}

export function filterCommandItems(
  items: Item[],
  query: string,
  version: string | null,
  prs: WorkPrStatuses,
  pinnedIds: readonly string[],
  decisionsOnly = false,
  releaseEnabled = true
) {
  const needle = query.trim().toLowerCase()
  const versionQuery = releaseEnabled && normalizeVersionKey(needle, true)
  const matching = items.filter(
    (i) =>
      (versionQuery && normalizeVersionKey(i.groupName ?? '') === versionQuery) ||
      [i.title, i.identifier, releaseEnabled ? i.groupName : null, i.description, i.liveSummary]
        .join(' ')
        .toLowerCase()
        .includes(needle)
  )
  const byId = new Map(matching.map((item) => [item.id, item]))
  const pinned = pinnedIds.flatMap((id) => byId.get(id) ?? [])
  const pinnedSet = new Set(pinnedIds)
  const regular: Item[] = []
  const crossVersion: Item[] = []
  for (const item of matching) {
    if (pinnedSet.has(item.id)) {
      continue
    }
    if (!releaseEnabled || !version || normalizeVersionKey(item.groupName ?? '') === version) {
      regular.push(item)
    } else if (item.waitingPrompts?.length) {
      crossVersion.push(item)
    }
  }
  const pinnedDecisions = pinned.filter((item) => commandNeedsDecision(item, prs))
  const groups = {
    pinned: decisionsOnly ? pinnedDecisions : pinned,
    pinnedDecisions,
    ...groupCommandItems(regular, prs)
  }
  const decisions = [...pinnedDecisions, ...groups.in_review, ...crossVersion]
  if (decisionsOnly) {
    groups.in_review.push(...crossVersion)
  }
  return { needle, matching, groups, decisions }
}

export function visibleCommandItems(
  groups: ReturnType<typeof filterCommandItems>['groups'],
  decisionsOnly: boolean,
  history: boolean,
  pinnedCollapsed = false
) {
  const pinned = pinnedCollapsed ? [] : groups.pinned
  if (decisionsOnly) {
    return [...(pinnedCollapsed ? [] : groups.pinnedDecisions), ...groups.in_review]
  }
  return [
    ...pinned,
    ...groupOrder.flatMap((key) => groups[key]),
    ...(history ? groups.history : [])
  ]
}

export function placePinnedWork(ids: string[], id: string, anchor: string | null, after: boolean) {
  if (id === anchor) {
    return ids
  }
  const next = ids.filter((entry) => entry !== id)
  const index = anchor === null ? next.length : next.indexOf(anchor)
  if (index < 0) {
    return ids
  }
  next.splice(index + Number(after), 0, id)
  return next
}

export function adjacentCommandItem(visible: Item[], currentId: string | undefined, step: number) {
  const index = visible.findIndex((row) => row.id === currentId)
  if (!visible.length) {
    return undefined
  }
  const next =
    index === -1 && step < 0 ? visible.length - 1 : (index + step + visible.length) % visible.length
  return visible[next]
}
