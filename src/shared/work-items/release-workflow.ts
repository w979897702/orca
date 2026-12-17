import { reviewWindows } from './data-review'
import { instructions, releaseRepositoryHint, type WorkflowStageId } from './workflow-stage-actions'
import type { WorkflowStages } from './workflow-stages'

export const releaseStages = [
  'fact_audit',
  'pre_review_regression',
  'data_review_t1',
  'data_review_t3',
  'data_review_t7'
] as const satisfies readonly WorkflowStageId[]
export function releaseStageRequest(
  item: { id: string; groupName?: string | null; workflowStages?: WorkflowStages },
  stage: WorkflowStageId
) {
  const target = { id: item.id, ifStageUpdatedAt: item.workflowStages?.[stage]?.updatedAt ?? null }
  const version = item.groupName ?? ''
  if (stage === 'fact_audit') {
    return { method: 'runFactAudit', params: { version, target } } as const
  }
  if (stage === 'pre_review_regression') {
    return { method: 'release.runPreReviewRegression', params: { version, target } } as const
  }
  const window = reviewWindows.find((value) => stage === `data_review_${value}`)
  if (!window) {
    throw new Error('版本阶段无效')
  }
  return { method: 'runDataReview', params: { version, window, target } } as const
}

export function releaseProgress(records?: WorkflowStages) {
  return `${releaseStages.filter((id) => ['done', 'skipped'].includes(records?.[id]?.status ?? 'idle')).length}/${releaseStages.length}`
}

export function releaseInstruction(
  item: { identifier: string; title: string; description: string; groupName?: string | null },
  stage: WorkflowStageId
) {
  const [name, action] = instructions[stage]
  return [
    `执行 ${item.identifier}「${item.groupName ?? item.title}」的「${name}」阶段。只执行本次指定的阶段。`,
    item.description,
    action,
    (stage === 'fact_audit' || stage === 'pre_review_regression') &&
      releaseRepositoryHint.replaceAll('<WORK-ID>', item.identifier),
    `核实结果后用 orca work stage set ${item.identifier} ${stage} done 更新进度，受阻时保留进行中并说明原因。`
  ]
    .filter(Boolean)
    .join('\n\n')
}
