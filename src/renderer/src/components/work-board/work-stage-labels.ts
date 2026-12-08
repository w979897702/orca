import type { Item } from './work-board-rpc'
import type { Translate } from '@/i18n/use-translate'
import type { WorkflowPreset } from '../../../../shared/work-items/workflow-preset'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'

export function workStageLabels(t: Translate, preset: WorkflowPreset) {
  return {
    prd_design_review: t('workBoard.stages.prd', 'PRD / design review'),
    tracking_review: t('workBoard.stages.trackingReview', 'Tracking review'),
    tech_design: t('workBoard.stages.techDesign', 'Technical design'),
    implement: t('workBoard.stages.implement', 'Implementation'),
    ui_acceptance: t('workBoard.stages.uiAcceptance', 'UI acceptance'),
    tracking_verify: t('workBoard.stages.trackingVerify', 'Tracking verification'),
    review_deliver:
      preset === 'quick_fix'
        ? t('workBoard.stages.deliver', 'Delivery')
        : t('workBoard.stages.reviewDeliver', 'Review and delivery'),
    verify: t('workBoard.stages.verify', 'Verification')
  } satisfies Record<WorkflowStageId, string>
}

export function currentWorkStage(item: Item) {
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  // 多个阶段同时运行时，展示最近一次启动的阶段。
  return stages
    .filter((id) => item.workflowStages[id]?.status === 'in_progress')
    .sort((a, b) =>
      (item.workflowStages[b].updatedAt ?? '').localeCompare(item.workflowStages[a].updatedAt ?? '')
    )[0]
}

export function nextWorkStage(item: Item) {
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  let previous: WorkflowStageId | undefined
  for (const stage of stages) {
    const status = item.workflowStages[stage]?.status ?? 'idle'
    if (status === 'done') {
      previous = stage
    }
    if (previous && status === 'idle') {
      return { previous, next: stage }
    }
  }
  return undefined
}
