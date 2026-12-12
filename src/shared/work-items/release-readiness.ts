import { workPrUrls } from './pr-status'
import { isPostReleaseDataReviewWork } from './data-review'
import type { MobileWorkBoardItem } from './mobile-work-board'
import {
  compareReleaseVersions,
  normalizeVersionKey,
  releaseMilestones,
  type ReleaseVersionEntry
} from './release-calendar'
import { needsWorkDecision } from './work-board-decisions'
import type { WorkDeliverySummary } from './workflow-delivery'

export type ReleaseWork = Pick<
  MobileWorkBoardItem,
  'identifier' | 'title' | 'status' | 'waiting' | 'prDiscovery'
> & {
  groupName: string | null
  display?: { status: MobileWorkBoardItem['status'] }
  deliverySummary: WorkDeliverySummary | null
}

export type BoardVersion<T extends ReleaseWork = ReleaseWork> = {
  version: string
  label: string
  entry?: ReleaseVersionEntry
  items: T[]
  requirements: T[]
  fact?: T
  regression?: T
  total: number
  done: number
  decisions: number
  reviewed: number
  withPr: number
  withRisks: number
  activeWork: boolean
}

export function emptyBoardVersion<T extends ReleaseWork>(
  version: string,
  label: string
): BoardVersion<T> {
  return {
    version,
    label,
    items: [],
    requirements: [],
    total: 0,
    done: 0,
    decisions: 0,
    reviewed: 0,
    withPr: 0,
    withRisks: 0,
    activeWork: false
  }
}

export function boardVersions<T extends ReleaseWork>(items: T[], calendar: ReleaseVersionEntry[]) {
  const versions = new Map<string, BoardVersion<T>>()
  function versionRow(version: string, label: string) {
    let row = versions.get(version)
    if (!row) {
      row = emptyBoardVersion<T>(version, label)
      versions.set(version, row)
    }
    return row
  }
  for (const entry of calendar) {
    versionRow(entry.version, entry.label).entry = entry
  }
  for (const item of items) {
    const version = normalizeVersionKey(item.groupName ?? '')
    if (!version) {
      continue
    }
    const row = versionRow(version, item.groupName!)
    if (!row.items.length || item.groupName === version) {
      row.label = item.groupName!
    }
    row.items.push(item)
    if (item.status === 'canceled' || isPostReleaseDataReviewWork(item)) {
      continue
    }
    if (item.title.endsWith(' 版本 Fact 核对')) {
      row.fact ??= item
      continue
    }
    if (item.title.endsWith(' 版本提审前回归')) {
      row.regression ??= item
      continue
    }
    row.requirements.push(item)
    row.total++
    const status = item.display?.status ?? item.status
    row.activeWork ||= status !== 'done' && status !== 'canceled'
    row.done += Number(status === 'done')
    row.decisions += Number(needsWorkDecision(item))
    row.reviewed += Number(item.deliverySummary?.reviewStatus === 'passed')
    row.withPr += Number(!!workPrUrls(item).length)
    row.withRisks += Number(!!item.deliverySummary?.risks?.length)
  }
  return [...versions.values()].sort(compareReleaseVersions)
}

const milestoneNames = { qa: '提测', freeze: '封板', release: '发版' }
const summaryGroups = {
  done: '已完成',
  in_progress: '进行中',
  in_review: '待拍板',
  todo: '待办',
  pending: '暂缓',
  canceled: '已取消'
} as const

export function releaseProgressSummary(row: BoardVersion, today: string): string {
  const lines = [`## ${row.entry?.label ?? row.label} 发版进度`, '']
  for (const milestone of releaseMilestones) {
    const date = row.entry?.[`${milestone}Date`]
    let schedule = '待定'
    if (date) {
      const days = (Date.parse(date) - Date.parse(today)) / 86_400_000
      const countdown = days === 0 ? '今天' : days > 0 ? `还有 ${days} 天` : `已过 ${-days} 天`
      schedule = `${date}（${countdown}）`
    }
    lines.push(`- ${milestoneNames[milestone]}：${schedule}`)
  }
  const rate = row.total ? `${Math.round((100 * row.done) / row.total)}%` : '—'
  lines.push(
    '',
    `**整体完成率** ${rate}（${row.done}/${row.total}） · 已过复核 ${row.reviewed} 项 · 有 PR ${row.withPr} 项 · 有未解决风险 ${row.withRisks} 项`
  )
  for (const [status, heading] of Object.entries(summaryGroups)) {
    const items = row.items.filter(
      (item) =>
        (needsWorkDecision(item) ? 'in_review' : (item.display?.status ?? item.status)) === status
    )
    if (!items.length && !['done', 'in_progress', 'in_review'].includes(status)) {
      continue
    }
    lines.push('', `### ${heading}（${items.length}）`)
    if (!items.length) {
      lines.push('- 无')
    }
    for (const item of items) {
      lines.push(`- ${item.identifier} ${item.title}`)
      for (const url of workPrUrls(item)) {
        lines.push(`  - PR：<${url}>`)
      }
      for (const risk of item.deliverySummary?.risks ?? []) {
        lines.push(`  - 未解决风险：${risk}`)
      }
    }
  }
  return lines.join('\n')
}

type Translate = (key: string, fallback: string) => string
export function gateLabel(work: ReleaseWork | undefined, t: Translate) {
  if (!work) {
    return t('workBoard.sentinel.notStarted', 'Not started')
  }
  return work.status === 'done'
    ? t('workBoard.sentinel.complete', 'Completed')
    : t('workBoard.sentinel.ongoing', 'In progress')
}
export function reviewGateLabel(
  review: { dispatch?: unknown } | undefined,
  ack: { t3?: string; t7?: string } | undefined,
  t: Translate
) {
  if (review?.dispatch) {
    return t('workBoard.calendar.reviewRunning', 'Review in progress')
  }
  if (review) {
    return t('workBoard.sentinel.due', 'Due')
  }
  return ack?.t3 || ack?.t7
    ? t('workBoard.sentinel.seen', 'Observed')
    : t('workBoard.sentinel.notDue', 'Not due')
}
