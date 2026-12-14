import { workDocUpdates, type DocWatchSnapshot } from './doc-watch'
import { pendingDataReviews, type DataReviewAcks, type DataReviewDispatches } from './data-review'
import { workPrUrls, workPrStatus, type WorkPrStatuses } from './pr-status'
import { releaseCountdown, type ReleaseCalendarState } from './release-calendar'
import { boardVersions, type ReleaseWork } from './release-readiness'
import type { ReleaseScheduleState } from './release-schedule'
import { scheduleDiffCount } from './release-schedule-diff'
import { workPriorityRank, needsReply, needsWorkDecision } from './work-board-decisions'
import type { WorkflowPreset } from './workflow-preset'
import { workflowStageIds, type WorkflowStages } from './workflow-stages'

type BriefWork = ReleaseWork & {
  display?: { status: ReleaseWork['status']; runningCount?: number }
  running?: boolean
  hasPendingQuestions?: boolean
  id: string
  priority: keyof typeof workPriorityRank
  workflowPreset: WorkflowPreset
  workflowStages: WorkflowStages
}
const reasonRank = { ci: 0, review: 1, waiting: 2 }
type BlockReason = keyof typeof reasonRank

export function buildDailyBrief({
  items,
  docItems = items,
  calendar,
  prStatuses,
  schedule,
  dataReviewAcks = {},
  dataReviewDispatches,
  scheduleUnreadCount,
  docWatch,
  today
}: {
  items: BriefWork[]
  docItems?: BriefWork[]
  calendar?: Pick<ReleaseCalendarState, 'versions'>
  prStatuses: WorkPrStatuses
  docWatch?: DocWatchSnapshot
  dataReviewAcks?: DataReviewAcks
  dataReviewDispatches?: DataReviewDispatches
  scheduleUnreadCount?: number
  schedule?: Pick<ReleaseScheduleState, 'unreadDiff'>
  today: string
}) {
  const dataReviews = pendingDataReviews(
    calendar?.versions ?? [],
    dataReviewAcks,
    today,
    dataReviewDispatches
  )
  const versions = boardVersions(docItems, calendar?.versions ?? [])
  const urgentVersions = versions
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
    const prs = workPrUrls(item).map((url) => workPrStatus(url, prStatuses))
    const reason = prs.some((pr) => pr?.needsAttention && pr.ciState === 'failing')
      ? 'ci'
      : prs.some((pr) => pr?.needsAttention && pr.reviewState === 'changes_requested')
        ? 'review'
        : needsReply(item)
          ? 'waiting'
          : null
    if (reason) {
      blockers.push({ item, reason })
    }
    if (
      !reason &&
      item.status === 'in_review' &&
      !item.running &&
      !item.display?.runningCount &&
      item.deliverySummary?.reviewStatus === 'passed' &&
      !item.deliverySummary.risks?.length &&
      item.deliverySummary.prUrls?.length &&
      prs.every(
        (pr) =>
          pr &&
          !pr.error &&
          pr.state === 'MERGED' &&
          pr.ciState === 'passing' &&
          pr.reviewState !== 'changes_requested'
      ) &&
      workflowStageIds[item.workflowPreset].every((id) => {
        const legacy =
          item.workflowPreset === 'standard' &&
          id === 'tracking_implement' &&
          !item.workflowStages[id]
        return ['done', 'skipped'].includes(
          item.workflowStages[legacy ? 'tracking_verify' : id]?.status
        )
      })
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
    count: scheduleUnreadCount ?? scheduleDiffCount(diff),
    added: diff?.added.length ?? 0,
    moved: diff?.versionChanged.length ?? 0,
    updated: (diff?.updated.length ?? 0) + (diff?.deleted?.length ?? 0)
  }
  const docUpdates = docItems
    .filter((item) => workDocUpdates(item, docWatch).length)
    .sort(byPriority)
  const covered = new Set([...blockers.map((b) => b.item.id), ...readyToFinish.map((i) => i.id)])
  const decisions = items.filter((i) => needsWorkDecision(i) && !covered.has(i.id)).sort(byPriority)
  const focusIds = new Set([
    ...covered,
    ...decisions.map((i) => i.id),
    ...docUpdates.map((i) => i.id)
  ])
  return {
    versions,
    dataReviewAcks,
    decisions,
    decisionRows: [
      ...decisions,
      ...blockers.filter((b) => b.reason === 'waiting').map((b) => b.item)
    ].sort(byPriority),
    prBlockers: blockers.filter((b) => b.reason !== 'waiting'),
    docUpdates,
    today,
    dataReviews,
    urgentVersions,
    blockers,
    readyToFinish,
    scheduleChanges,
    totalFocusCount:
      focusIds.size + dataReviews.length + urgentVersions.length + scheduleChanges.count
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
    '待拍板',
    brief.decisions.map((item) => `${item.identifier} ${item.title}`)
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
    brief.dataReviews.map((v) =>
      v.dispatch
        ? `${v.label} · T+${v.window.slice(1)} · 复盘进行中`
        : `${v.label} · T+${v.window.slice(1)} · 已上线 ${v.days} 天`
    )
  )
  return lines.join('\n')
}
