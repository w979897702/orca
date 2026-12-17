import { normalizeDeliveryScope, type DeliveryScope } from './delivery-scope'
import type { WorkflowStageId, WorkflowStages } from './workflow-stages'

export const deliveryReviewStatuses = ['pending', 'passed', 'changes_requested', 'skipped'] as const
export type DeliveryReviewStatus = (typeof deliveryReviewStatuses)[number]
export type WorkUiEvidence = { path: string; caption?: string }
export const maxUiEvidenceImages = 12

export function parseUiEvidenceLine(line: string): WorkUiEvidence {
  const split = line.indexOf('|')
  const path = (split === -1 ? line : line.slice(0, split)).trim()
  const caption = split === -1 ? '' : line.slice(split + 1).trim()
  return caption ? { path, caption } : { path }
}

export function isUiEvidencePath(value: string) {
  return (
    /^(?:\/(?![/\\])|[a-z]:[/\\])/i.test(value) &&
    !value.includes('\0') &&
    !value.split(/[/\\]/).includes('..')
  )
}

export type WorkDeliverySummary = {
  prUrls?: string[]
  reviewStatus?: DeliveryReviewStatus
  reviewSummary?: string
  uiEvidence?: WorkUiEvidence[]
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
    $meta?: {
      workflowPreset?: 'release'
      deliveryScope?: DeliveryScope
      autoPilotUntil?: WorkflowStageId | null
      delivery?: WorkDeliverySummary
    }
  } = JSON.parse(json)
  return {
    ...($meta?.workflowPreset === 'release' && { workflowPreset: $meta.workflowPreset }),
    workflowStages,
    deliveryScope: normalizeDeliveryScope($meta?.deliveryScope),
    autoPilotUntil: $meta?.autoPilotUntil ?? null,
    deliverySummary: $meta?.delivery ?? null
  }
}
