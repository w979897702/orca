import type { Item } from './work-board-rpc'
import type { Translate } from '@/i18n/use-translate'
import type { WorkflowPreset } from '../../../../shared/work-items/workflow-preset'
import {
  standardProgress,
  workflowStageIds,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'

export function workStageLabels(t: Translate, preset: WorkflowPreset) {
  return {
    prd_design_review: t('workBoard.stages.prd', 'PRD / design review'),
    tracking_review: t('workBoard.stages.trackingReview', 'Tracking review'),
    tech_design: t('workBoard.stages.techDesign', 'Technical design'),
    implement: t('workBoard.stages.implement', 'Feature implementation'),
    tracking_implement: t('workBoard.stages.trackingImplement', 'Tracking implementation'),
    ui_acceptance: t('workBoard.stages.uiAcceptance', 'UI acceptance'),
    tracking_verify: t('workBoard.stages.trackingVerify', 'Tracking verification'),
    review_deliver:
      preset === 'quick_fix'
        ? t('workBoard.stages.deliver', 'Delivery')
        : t('workBoard.stages.reviewDeliver', 'Review and delivery'),
    verify: t('workBoard.stages.verify', 'Verification')
  } satisfies Record<WorkflowStageId, string>
}

export { currentWorkStage } from '../../../../shared/work-items/workflow-stages'

export function trackProgress(item: Item, t: Translate) {
  return standardProgress(
    item.workflowStages,
    item.deliveryScope,
    t('workBoard.stages.feature', 'Feature'),
    t('workBoard.stages.tracking', 'Tracking')
  )
}
export function nextWorkStage(
  item: Item,
  stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
) {
  if (stages.some((id) => item.workflowStages[id]?.status === 'in_progress')) {
    return undefined
  }
  const next = stages.find((id) => (item.workflowStages[id]?.status ?? 'idle') === 'idle')
  return next ? { next } : undefined
}
