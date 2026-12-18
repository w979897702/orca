import { releaseProgress } from '../../../src/shared/work-items/release-workflow'
import type { WorkTodoActions } from './use-mobile-work-todos'
import { deliveryScopes, type DeliveryScope } from '../../../src/shared/work-items/delivery-scope'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileWorkBoardItem } from '../../../src/shared/work-items/mobile-work-board'
import {
  activeWorkStages,
  currentWorkStage,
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
    fact_audit: t('workBoard.stages.factAudit', 'FACT audit'),
    pre_review_regression: t('workBoard.calendar.preReviewRegression', 'Pre-submission regression'),
    data_review_t1: t('workBoard.stages.dataReview', 'T+{{day}} data review', { day: 1 }),
    data_review_t3: t('workBoard.stages.dataReview', 'T+{{day}} data review', { day: 3 }),
    data_review_t7: t('workBoard.stages.dataReview', 'T+{{day}} data review', { day: 7 }),
    prd_design_review: t('workBoard.stages.prd', 'PRD / design review'),
    tracking_review: t('workBoard.stages.trackingReview', 'Tracking review'),
    tech_design: t('workBoard.stages.techDesign', 'Technical design'),
    implement: t('workBoard.stages.implement', 'Feature implementation'),
    tracking_implement: t('workBoard.stages.trackingImplement', 'Tracking implementation'),
    feature_test: t('workBoard.stages.featureTest', 'Feature testing'),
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
    server: t('workBoard.native.scopeServer', 'Server only'),
    custom: t('workBoard.native.scopeCustom', 'Selected repos')
  }
  return deliveryScopes.map((value) => ({ value, label: labels[value] }))
}
export function workPresetLabels(t: Translate) {
  return {
    standard: t('workBoard.native.presetStandard', 'Standard request'),
    release: t('workBoard.native.presetRelease', 'Release management'),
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

export function workStageProgress(item: MobileWorkBoardItem, t: Translate, tile = false) {
  const preset = item.workflowPreset ?? 'standard'
  const stages: readonly WorkflowStageId[] = workflowStageIds[preset]
  const records = item.workflowStages
  if (preset === 'release') {
    return `${workPresetLabels(t).release} · ${releaseProgress(records)}`
  }
  if (preset === 'standard' && !item.directDirectory && item.workflowPreset) {
    const labels = workStageLabels(t, preset)
    const active = activeWorkStages({ workflowPreset: preset, workflowStages: records ?? {} })
      .map((id) => labels[id])
      .join(' + ')
    const progress = standardProgress(
      records,
      item.deliveryScope,
      t('workBoard.stages.feature', 'Feature'),
      t('workBoard.stages.tracking', 'Tracking')
    )
    if (tile && active) {
      return active
    }
    return active ? [active, progress].join(' · ') : progress
  }
  if (!records || !stages.some((id) => records[id] && records[id].status !== 'idle')) {
    return null
  }
  const active = currentWorkStage({ workflowPreset: preset, workflowStages: records })
  const index = stages.indexOf(active)
  return active
    ? `${workStageLabels(t, preset)[active]} · ${index + 1}/${stages.length}`
    : `${stages.filter((id) => ['done', 'skipped'].includes(records[id]?.status)).length}/${stages.length}`
}

export type WorkBoardPatch = {
  groupName?: string | null
  status?: MobileWorkBoardItem['status']
  deliveryScope?: DeliveryScope
  workflowPreset?: WorkflowPreset
  crossReviewMode?: CrossReviewMode
  confirmedTodoIds?: string[]
}
export type WorkBoardWorkflowActions = {
  todos?: WorkTodoActions
  update: (
    id: string,
    version: number | undefined,
    patch: WorkBoardPatch
  ) => Promise<{ confirmation?: string[]; contextSyncWarning?: string | null }>
  restoreWorkspace: (workspaceId: string) => Promise<void>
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
