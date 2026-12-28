import { requiresTracking } from './delivery-scope'
import type { MobileWorkBoardItem } from './mobile-work-board'
import { workPrStatus, workPrUrls, type WorkPrStatuses } from './pr-status'
import { needsReply } from './work-board-decisions'
import {
  isTrackingTrackSettled,
  mainTrackStages,
  standardTrackingTrackStages,
  type WorkflowStageId
} from './workflow-stages'

export type FinishWork = Pick<
  MobileWorkBoardItem,
  | 'status'
  | 'originalStatus'
  | 'deliveryScope'
  | 'workflowPreset'
  | 'workflowStages'
  | 'deliverySummary'
  | 'todoCount'
  | 'waiting'
  | 'hasPendingQuestions'
  | 'running'
  | 'prDiscovery'
> & {
  repos?: readonly string[]
  display?: {
    status: MobileWorkBoardItem['status']
    runningCount?: number
    pendingQuestionThreadIds?: string[]
  }
}

export type WorkFinishBlocker =
  | { kind: 'todo' | 'risks'; count: number }
  | { kind: 'main_stage' | 'tracking'; stages: WorkflowStageId[] }
  | {
      kind:
        | 'pr_unmerged'
        | 'pr_unknown'
        | 'pr_ci_failing'
        | 'pr_ci_unverified'
        | 'pr_changes_requested'
      url: string
    }
  | { kind: 'pr_missing' | 'review_pending' | 'running' | 'waiting_reply' | 'not_in_review' }

export function workFinishBlockers(item: FinishWork, prs: WorkPrStatuses): WorkFinishBlocker[] {
  const preset = item.workflowPreset ?? 'standard'
  const records = item.workflowStages ?? {}
  const stages = mainTrackStages(item).filter(
    (id) => !['done', 'skipped'].includes(records[id]?.status)
  )
  const missing: WorkFinishBlocker[] = []
  if (preset === 'release') {
    return stages.length ? [{ kind: 'main_stage', stages }] : []
  }
  const status = item.display?.status ?? item.status
  if (
    status === 'done' ||
    status === 'canceled' ||
    (item.originalStatus ?? item.status) !== 'in_review'
  ) {
    missing.push({ kind: 'not_in_review' })
  }
  if (item.running || item.display?.runningCount) {
    missing.push({ kind: 'running' })
  }
  if (needsReply(item)) {
    missing.push({ kind: 'waiting_reply' })
  }
  if (item.todoCount) {
    missing.push({ kind: 'todo', count: item.todoCount })
  }

  if (stages.length) {
    missing.push({ kind: 'main_stage', stages })
  }
  if (preset === 'standard' && requiresTracking(item.deliveryScope)) {
    // 旧七阶段流程未单列埋点开发，沿用埋点验收状态。
    const tracking = records.tracking_implement
      ? records
      : { ...records, tracking_implement: records.tracking_verify }
    if (!isTrackingTrackSettled(tracking)) {
      const unfinished = standardTrackingTrackStages.filter(
        (id) => !['done', 'skipped'].includes(tracking[id]?.status)
      )
      missing.push({
        kind: 'tracking',
        stages: unfinished.length
          ? unfinished
          : standardTrackingTrackStages.filter((id) => tracking[id]?.status === 'skipped')
      })
    }
  }
  const summary = item.deliverySummary
  if (summary?.reviewStatus !== 'passed') {
    missing.push({ kind: 'review_pending' })
  }
  if (summary?.risks?.length) {
    missing.push({ kind: 'risks', count: summary.risks.length })
  }
  if (!summary?.prUrls?.length) {
    missing.push({ kind: 'pr_missing' })
  }
  for (const url of workPrUrls(item)) {
    const pr = workPrStatus(url, prs)
    if (!pr || pr.error) {
      missing.push({ kind: 'pr_unknown', url })
      continue
    }
    if (pr.state !== 'MERGED') {
      missing.push({ kind: 'pr_unmerged', url })
    }
    if (pr.ciState !== 'passing') {
      missing.push({ kind: pr.ciState === 'failing' ? 'pr_ci_failing' : 'pr_ci_unverified', url })
    }
    if (pr.reviewState === 'changes_requested') {
      missing.push({ kind: 'pr_changes_requested', url })
    }
  }
  return missing
}
