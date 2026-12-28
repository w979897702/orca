import type { WorkflowPreset } from '#shared/work-items/workflow-preset'
import { stageRunBlocker, type WorkflowStageId } from '#shared/work-items/workflow-stages'

export function assertWorkStagePreset(preset: WorkflowPreset) {
  if (preset === 'release') {
    throw new Error('版本总控请从桌面或手机的版本专用入口运行，以便汇总版本改动')
  }
}

export function assertWorkStageRequirements(
  item: Parameters<typeof stageRunBlocker>[0],
  stage: WorkflowStageId
) {
  const blocker = stageRunBlocker(item, stage)
  if (blocker) {
    throw new Error(
      {
        hidden: '当前工作项不适用需求 FACT 核对',
        both: '需先完成功能开发、埋点开发（或跳过埋点）',
        implement: '需先完成功能开发',
        tracking_implement: '需先完成埋点开发（或跳过埋点）'
      }[blocker]
    )
  }
}
