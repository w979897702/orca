import { expect, it } from 'vitest'
import { mobileStageWorkItem } from './mobile-work-board'
import { buildDocWatchReviewInstruction } from './doc-watch-instruction'
import { MobileWorkStageSet, WorkStageSet } from './work-board-params'
import { workFinishBlockers } from './work-finish-blockers'
import {
  activeWorkStages,
  autoPilotInstruction,
  mainTrackStages,
  nextWorkStage,
  stageRunBlocker,
  standardProgress,
  type WorkflowStages,
  workflowStageIds,
  workflowStageInstruction
} from './workflow-stages'

it('两种预设按约定顺序生成带资料、仓库、技能和阶段回写命令的指令', () => {
  expect(workflowStageIds.standard).toEqual([
    'prd_design_review',
    'tech_design',
    'implement',
    'feature_test',
    'ui_acceptance',
    'fact_audit',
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
  const delivery = workflowStageInstruction(item, 'review_deliver', {
    repositories: [{ name: 'mobile' }]
  })
  expect(delivery).toContain('fact_audit 已 done 或 skipped')
  expect(delivery).not.toContain('mobile-fact-audit')
  expect(quick).toContain('mobile-fact-audit')
  expect(quick).toContain('「交付」阶段')
  expect(quick).toContain('豁免独立交叉复核')
})

const done = { status: 'done' } as const
const skipped = { status: 'skipped' } as const
const active = { status: 'in_progress' } as const
const beforeFact = {
  prd_design_review: done,
  tech_design: done,
  implement: done,
  feature_test: done,
  ui_acceptance: done,
  tracking_review: skipped,
  tracking_implement: skipped,
  tracking_verify: skipped
}
const work = {
  identifier: 'WORK-7',
  workflowPreset: 'standard',
  title: '需求',
  description: '',
  crossReviewMode: 'auto',
  status: 'in_review',
  workflowStages: beforeFact,
  autoPilotUntil: 'review_deliver'
} as const

it('同一份进度按交付范围和仓库计算下一步、交付门禁和自动驾驶，保留老单结果', () => {
  for (const deliveryScope of [undefined, 'client', 'fullstack', 'custom'] as const) {
    const item = { ...work, deliveryScope, repos: ['Mobile'] }
    expect(standardProgress(item, '功能', '埋点')).toBe('功能 5/7')
    expect(nextWorkStage(item)?.next).toBe('fact_audit')
    expect(autoPilotInstruction(item)).toContain('stage run WORK-7 fact_audit')
    expect(workFinishBlockers(item, {})).toContainEqual({
      kind: 'main_stage',
      stages: ['fact_audit', 'review_deliver']
    })
  }
  const custom = { ...work, deliveryScope: 'custom', repos: ['mobile-web'] } as const
  const started = { ...custom, workflowStages: { ...beforeFact, fact_audit: active } }
  expect(activeWorkStages(started)).toEqual(['fact_audit'])
  expect(nextWorkStage(started)).toBeUndefined()
  for (const item of [custom, { ...started, deliveryScope: 'server' as const }]) {
    expect(standardProgress(item, '功能', '埋点')).toBe('功能 5/6')
    expect(nextWorkStage(item, workflowStageIds.standard)?.next).toBe('review_deliver')
    expect(activeWorkStages(item)).toEqual([])
    expect(autoPilotInstruction(item)).not.toContain('fact_audit')
    expect(workFinishBlockers(item, {})).toContainEqual({
      kind: 'main_stage',
      stages: ['review_deliver']
    })
  }
  for (const review_deliver of [done, skipped, active]) {
    const old = { ...work, workflowStages: { ...beforeFact, review_deliver } }
    expect(mainTrackStages(old)).not.toContain('fact_audit')
    expect(autoPilotInstruction(old)).not.toContain('fact_audit')
  }
  for (const fact_audit of [done, skipped]) {
    const closed = { ...work, workflowStages: { ...beforeFact, fact_audit } }
    expect(nextWorkStage(closed)?.next).toBe('review_deliver')
    expect(workflowStageInstruction(closed, 'review_deliver')).not.toContain(
      'collect_fact_scope.py'
    )
    expect(
      workFinishBlockers(
        { ...closed, workflowStages: { ...closed.workflowStages, review_deliver: done } },
        {}
      ).some((b) => b.kind === 'main_stage')
    ).toBe(false)
  }
})

it('只要求适用的开发阶段完成，允许与测试和验收并行，版本预设独立启动', () => {
  const custom = { ...work, deliveryScope: 'custom', repos: ['mobile'] } as const
  const check = (workflowStages: WorkflowStages) =>
    stageRunBlocker({ ...custom, workflowStages }, 'fact_audit')
  expect(check({ implement: done })).toBeUndefined()
  expect(check({ implement: done, tracking_review: active })).toBe('tracking_implement')
  expect(
    check({ implement: done, tracking_implement: done, tracking_verify: active })
  ).toBeUndefined()
  expect(check({ ...beforeFact, implement: skipped })).toBe('implement')
  expect(check(beforeFact)).toBeUndefined()
  expect(
    stageRunBlocker(
      { ...work, workflowStages: { implement: done, tracking_implement: skipped } },
      'fact_audit'
    )
  ).toBe('tracking_implement')
  const release = { ...work, workflowPreset: 'release', workflowStages: {} } as const
  expect(stageRunBlocker(release, 'fact_audit')).toBeUndefined()
  expect(nextWorkStage(release)?.next).toBe('fact_audit')
  expect(workflowStageInstruction(release, 'fact_audit')).toContain('release 模式')
  const pilot = autoPilotInstruction(work)
  expect(pilot).toContain('tracking_implement')
  expect(pilot).toContain('缺项立即暂停')
  expect(pilot).toContain('collect_fact_scope.py --mode work')
  expect(pilot).toContain('暂停等待用户确认')
})

it('手机只能通过运行入口计次，手动回写仍可使用状态版本', () => {
  const input = { id: 'WORK-7', stage: 'fact_audit', status: 'in_progress', ifStageUpdatedAt: null }
  const run = { ...input, incrementRunCount: true }
  expect(MobileWorkStageSet.safeParse(run).success).toBe(false)
  expect(MobileWorkStageSet.parse(input)).toEqual(input)
  expect(WorkStageSet.parse(run)).toEqual(run)
})

it('手机解析阶段上下文后，资料核对排除服务端隐藏的 FACT 并优先使用当前工作区仓库', () => {
  const item = {
    ...work,
    id: 'work',
    orcaCoordinator: null,
    repos: ['platform'],
    workflowStages: {
      feature_test: { ...active, updatedAt: '2026-12-26' },
      fact_audit: { ...active, updatedAt: '2026-12-27' }
    }
  }
  const server = mobileStageWorkItem.parse({ ...item, deliveryScope: 'server' })
  const instruction = buildDocWatchReviewInstruction(server, undefined, [])
  expect(instruction).toContain('当前阶段：feature_test。关联仓库：platform')
  expect(instruction).not.toContain('fact_audit')
  const custom = mobileStageWorkItem.parse({ ...item, deliveryScope: 'custom' })
  expect(buildDocWatchReviewInstruction(custom, ['mobile'], [])).toContain(
    '当前阶段：fact_audit。关联仓库：mobile'
  )
  expect(buildDocWatchReviewInstruction(custom, [], [])).toContain('关联仓库：未关联')
})
