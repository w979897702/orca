import type { WorkflowStageId, WorkflowStages } from './workflow-stages'

export const deliveryReviewStatuses = ['pending', 'passed', 'changes_requested', 'skipped'] as const
export type DeliveryReviewStatus = (typeof deliveryReviewStatuses)[number]
export type WorkDeliverySummary = {
  prUrls?: string[]
  reviewStatus?: DeliveryReviewStatus
  reviewSummary?: string
  uiSummary?: string
  trackingSummary?: string
  risks?: string[]
  updatedAt?: string
}

export function parseWorkflowState(json: string) {
  const {
    $meta,
    ...workflowStages
  }: WorkflowStages & {
    $meta?: { autoPilotUntil?: WorkflowStageId | null; delivery?: WorkDeliverySummary }
  } = JSON.parse(json)
  return {
    workflowStages,
    autoPilotUntil: $meta?.autoPilotUntil ?? null,
    deliverySummary: $meta?.delivery ?? null
  }
}
