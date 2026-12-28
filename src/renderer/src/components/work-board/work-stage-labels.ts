import { releaseProgress } from '../../../../shared/work-items/release-workflow'
import type { Item } from './work-board-rpc'
import type { Translate } from '@/i18n/use-translate'
import type { WorkflowPreset } from '../../../../shared/work-items/workflow-preset'
import {
  activeWorkStages,
  nextWorkStage,
  visibleWorkStages,
  standardProgress,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'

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

export { currentWorkStage, nextWorkStage } from '../../../../shared/work-items/workflow-stages'

export function trackSuggestion(
  item: Pick<Item, 'workflowPreset' | 'workflowStages' | 'deliveryScope' | 'repos'>,
  ids: readonly WorkflowStageId[],
  selectedStage: WorkflowStageId | null
) {
  const next = nextWorkStage(item, ids)?.next
  return { next, run: next !== selectedStage ? next : undefined }
}

export function workStageIds(item: Item): readonly WorkflowStageId[] {
  return item.summaryOnly || !item.workflowStages ? [] : visibleWorkStages(item)
}

export function activeStageNames(item: Item, t: Translate) {
  if (!workStageIds(item).length) {
    return ''
  }
  const labels = workStageLabels(t, item.workflowPreset)
  return activeWorkStages(item)
    .map((id) => labels[id])
    .join(' + ')
}

export function stageSubtitle(item: Item, t: Translate) {
  return [activeStageNames(item, t), trackProgress(item, t)].filter(Boolean).join(' · ')
}

export function trackProgress(item: Item, t: Translate) {
  if (!workStageIds(item).length) {
    return ''
  }
  if (item.workflowPreset === 'release') {
    return `${t('workBoard.native.presetRelease', 'Release management')} · ${releaseProgress(item.workflowStages)}`
  }
  return standardProgress(
    item,
    t('workBoard.stages.feature', 'Feature'),
    t('workBoard.stages.tracking', 'Tracking')
  )
}

export function stageConfirmation(t: Translate, label: string, reset: boolean) {
  const action = reset
    ? t('workBoard.stages.reset', 'Reset to not started')
    : t('workBoard.panel.rerun', 'Run again')
  return {
    title: `${action} · ${label}`,
    description: reset
      ? t('workBoard.finish.reset', 'This clears the stage status. It does not undo code changes.')
      : t(
          'workBoard.finish.rerun',
          'This resends the instruction to the coordinator and sets the stage to in progress.'
        ),
    confirmLabel: action,
    ignoresOpeningGesture: true
  }
}
