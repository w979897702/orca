import { workDocUpdates, type DocWatchSnapshot } from './doc-watch'
import { pendingDataReviews, type DataReviewAcks } from './data-review'
import { workPrStatus, type WorkPrStatuses } from './pr-status'
import { releaseCountdown, type ReleaseCalendarState } from './release-calendar'
import { boardVersions, type ReleaseWork } from './release-readiness'
import type { ReleaseScheduleState } from './release-schedule'
import { scheduleDiffCount } from './release-schedule-diff'
import { workPriorityRank } from './work-board-decisions'
import type { WorkflowPreset } from './workflow-preset'
import { currentWorkStage, type WorkflowStages } from './workflow-stages'

type BriefWork = ReleaseWork & {
  id: string
  priority: keyof typeof workPriorityRank
  workflowPreset: WorkflowPreset
  workflowStages: WorkflowStages
}
const reasonRank = { ci: 0, review: 1, waiting: 2 }
type BlockReason = keyof typeof reasonRank

export function buildDailyBrief({
  items,
  calendar,
  prStatuses,
  schedule,
  dataReviewAcks = {},
  docWatch,
  docItems = items,
  today
}: {
  items: BriefWork[]
  calendar?: Pick<ReleaseCalendarState, 'versions'>
  prStatuses: WorkPrStatuses
  docWatch?: DocWatchSnapshot
  docItems?: BriefWork[]
  dataReviewAcks?: DataReviewAcks
  schedule?: Pick<ReleaseScheduleState, 'unreadDiff'>
  today: string
}) {
  const dataReviews = pendingDataReviews(calendar?.versions ?? [], dataReviewAcks, today)
  const urgentVersions = boardVersions(items, calendar?.versions ?? [])
    .flatMap((row) => {
      const entry = row.entry
      if (!entry) {
        return []
      }
      const countdown = releaseCountdown(entry, today)
      const node =
        countdown && countdown.urgency !== 'released'
          ? countdown
          : row.activeWork && entry.releaseDate && entry.releaseDate < today
            ? {
                milestone: 'release' as const,
                days: (Date.parse(entry.releaseDate) - Date.parse(today)) / 86_400_000
              }
            : null
      if (!node || node.days > 3) {
        return []
      }
      const { version, done, total, decisions } = row
      return [
        {
          version,
          label: entry.label,
          done,
          total,
          completionRate: total ? Math.round((100 * done) / total) : null,
          decisions,
          milestone: node.milestone,
          date: entry[`${node.milestone}Date`]!,
          days: node.days
        }
      ]
    })
    .sort((a, b) => a.days - b.days)
  const blockers: { item: BriefWork; reason: BlockReason }[] = []
  const readyToFinish: BriefWork[] = []
  for (const item of items) {
    const status = item.display?.status ?? item.status
    if (status === 'done' || status === 'canceled') {
      continue
    }
    const prs = (item.deliverySummary?.prUrls ?? []).map((url) => workPrStatus(url, prStatuses))
    const reason = prs.some((pr) => pr?.needsAttention && pr.ciState === 'failing')
      ? 'ci'
      : prs.some((pr) => pr?.needsAttention && pr.reviewState === 'changes_requested')
        ? 'review'
        : item.waiting
          ? 'waiting'
          : null
    if (reason) {
      blockers.push({ item, reason })
    }
    if (
      (item.status === 'in_review' || currentWorkStage(item) === 'review_deliver') &&
      !prs.some((pr) => pr?.ciState === 'failing')
    ) {
      readyToFinish.push(item)
    }
  }
  const byPriority = (a: BriefWork, b: BriefWork) =>
    workPriorityRank[a.priority] - workPriorityRank[b.priority] ||
    a.identifier.localeCompare(b.identifier, 'en', { numeric: true })
  blockers.sort((a, b) => reasonRank[a.reason] - reasonRank[b.reason] || byPriority(a.item, b.item))
  readyToFinish.sort(byPriority)
  const diff = schedule?.unreadDiff
  const scheduleChanges = {
    count: scheduleDiffCount(diff),
    added: diff?.added.length ?? 0,
    moved: diff?.versionChanged.length ?? 0,
    updated: diff?.updated.length ?? 0
  }
  const docUpdates = docItems
    .filter((item) => workDocUpdates(item, docWatch).length)
    .sort(byPriority)
  return {
    docUpdates,
    today,
    dataReviews,
    urgentVersions,
    blockers,
    readyToFinish,
    scheduleChanges,
    totalFocusCount:
      docUpdates.length +
      dataReviews.length +
      urgentVersions.length +
      blockers.length +
      readyToFinish.length +
      scheduleChanges.count
  }
}
export type DailyBrief = ReturnType<typeof buildDailyBrief>

export function formatDailyBriefMarkdown(brief: DailyBrief) {
  const lines = [`## 今日焦点 · ${brief.today}`]
  if (!brief.totalFocusCount) {
    return [...lines, '', '今日焦点已清空，暂无紧急阻塞'].join('\n')
  }
  const section = (heading: string, rows: string[]) => {
    if (rows.length) {
      lines.push('', `### ${heading}`, ...rows.map((row) => `- ${row}`))
    }
  }
  const milestones = { qa: '提测', freeze: '封板', release: '发版' }
  const reasons = { ci: 'CI 失败', review: 'Review 需修改', waiting: '等待回复' }
  section(
    '临近版本',
    brief.urgentVersions.map(
      (v) =>
        `${v.label} · ${v.date} ${milestones[v.milestone]}${v.days < 0 ? `（逾期 ${-v.days} 天）` : ''} · 已完成 ${v.done}/${v.total}${v.completionRate === null ? '' : `（${v.completionRate}%）`} · 待拍板 ${v.decisions} 项`
    )
  )
  section(
    '高优阻塞',
    brief.blockers.map(
      ({ item, reason }) => `${reasons[reason]} · ${item.identifier} ${item.title}`
    )
  )
  section(
    'PRD / Figma 更新',
    brief.docUpdates.map((item) => `${item.identifier} ${item.title}`)
  )
  const changes = brief.scheduleChanges
  section(
    '排期新变动',
    changes.count
      ? [
          `${changes.count} 项未读 · 新增 ${changes.added} · 移期 ${changes.moved} · 更新 ${changes.updated}`
        ]
      : []
  )
  section(
    '今日收口候选',
    brief.readyToFinish.map((item) => `${item.identifier} ${item.title}`)
  )
  section(
    '上线后数据观察',
    brief.dataReviews.map((v) => `${v.label} · T+${v.window.slice(1)} · 已上线 ${v.days} 天`)
  )
  return lines.join('\n')
}
