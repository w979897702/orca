import { deliveryScopes, type DeliveryScope } from '../../../src/shared/work-items/delivery-scope'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileWorkBoardItem } from '../../../src/shared/work-items/mobile-work-board'
import {
  standardProgress,
  workflowStageIds,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../src/shared/work-items/workflow-stages'
import type {
  WorkflowPreset,
  CrossReviewMode
} from '../../../src/shared/work-items/workflow-preset'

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

export function workScopeOptions(t: Translate) {
  const labels = {
    client: t('workBoard.native.scopeClient', 'Client only'),
    fullstack: t('workBoard.native.scopeFullstack', 'Client + server'),
    server: t('workBoard.native.scopeServer', 'Server only')
  }
  return deliveryScopes.map((value) => ({ value, label: labels[value] }))
}
export function workPresetLabels(t: Translate) {
  return {
    standard: t('workBoard.native.presetStandard', 'Standard request'),
    quick_fix: t('workBoard.native.presetQuickFix', 'Quick fix')
  }
}
export function workReviewLabels(t: Translate) {
  return {
    auto: t('workBoard.reviewAsNeeded', 'As needed'),
    required: t('workBoard.native.crossReviewRequired', 'Required'),
    off: t('workBoard.native.crossReviewOff', 'Off')
  }
}

export function workStageProgress(item: MobileWorkBoardItem, t: Translate) {
  const preset = item.workflowPreset ?? 'standard'
  const stages: readonly WorkflowStageId[] = workflowStageIds[preset]
  const records = item.workflowStages
  if (preset === 'standard' && !item.directDirectory && item.workflowPreset) {
    return standardProgress(
      records,
      item.deliveryScope,
      t('workBoard.stages.feature', 'Feature'),
      t('workBoard.stages.tracking', 'Tracking')
    )
  }
  if (!records || !stages.some((id) => records[id] && records[id].status !== 'idle')) {
    return null
  }
  const active = stages
    .filter((id) => records[id]?.status === 'in_progress')
    .sort((a, b) => (records[b].updatedAt ?? '').localeCompare(records[a].updatedAt ?? ''))[0]
  const index = stages.indexOf(active)
  return active
    ? `${workStageLabels(t, preset)[active]} · ${index + 1}/${stages.length}`
    : `${stages.filter((id) => records[id]?.status === 'done').length}/${stages.length}`
}

export type WorkBoardPatch = {
  status?: 'in_progress' | 'done'
  deliveryScope?: DeliveryScope
  workflowPreset?: WorkflowPreset
  crossReviewMode?: CrossReviewMode
  confirmedTodoIds?: string[]
}
export type WorkBoardWorkflowActions = {
  update: (
    id: string,
    version: number,
    patch: WorkBoardPatch
  ) => Promise<{ confirmation?: string[]; contextSyncWarning?: string | null }>
  setStage: (
    item: MobileWorkBoardItem,
    id: WorkflowStageId,
    status: WorkflowStageStatus
  ) => Promise<void>
  runStage: (
    item: MobileWorkBoardItem,
    id: WorkflowStageId,
    current: () => boolean
  ) => Promise<void>
  setPilot: (
    id: string,
    untilStage: WorkflowStageId | null
  ) => Promise<{ contextSyncWarning?: string | null }>
}
