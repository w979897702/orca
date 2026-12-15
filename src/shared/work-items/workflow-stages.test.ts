import { expect, it } from 'vitest'
import { workflowStageIds, workflowStageInstruction } from './workflow-stages'

it('两种预设按约定顺序生成带资料、仓库、技能和阶段回写命令的指令', () => {
  expect(workflowStageIds.standard).toEqual([
    'prd_design_review',
    'tech_design',
    'implement',
    'feature_test',
    'ui_acceptance',
    'review_deliver',
    'tracking_review',
    'tracking_implement',
    'tracking_verify'
  ])
  expect(workflowStageIds.quick_fix).toEqual(['implement', 'verify', 'review_deliver'])
  const item = {
    identifier: 'WORK-21',
    title: '通知入口',
    description: '确认曝光时机',
    crossReviewMode: 'required',
    workflowPreset: 'standard'
  } as const
  const instruction = workflowStageInstruction(item, 'tracking_review', {
    repositories: [{ name: 'mobile' }],
    resources: [{ name: '埋点表', url: 'https://example.org/tracking' }]
  })
  for (const expected of [
    'WORK-21',
    '通知入口',
    '确认曝光时机',
    '埋点评审',
    'mobile',
    'https://example.org/tracking',
    '必须独立交叉复核',
    'orbit-tracking',
    '`orca work stage set WORK-21 tracking_review done`'
  ]) {
    expect(instruction).toContain(expected)
  }
  const quick = workflowStageInstruction(
    { ...item, workflowPreset: 'quick_fix', crossReviewMode: 'off' },
    'review_deliver'
  )
  expect(instruction).not.toContain('mobile-fact-audit')
  for (const [name, expected] of [
    ['Mobile', true],
    ['mobile-web', false]
  ] as const) {
    const delivery = workflowStageInstruction(item, 'review_deliver', { repositories: [{ name }] })
    expect(delivery.includes('mobile-fact-audit Skill（--mode work）')).toBe(expected)
  }
  expect(quick).toContain('「交付」阶段')
  expect(quick).toContain('豁免独立交叉复核')
})
