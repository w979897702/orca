import {
  instructions,
  quickFixChecks,
  stageAction,
  stageCollaboration,
  stageScope,
  type WorkflowStageId
} from './workflow-stage-actions'
export { quickFixChecks, type WorkflowStageId }
import { releaseInstruction, releaseStages } from './release-workflow'
import { workStageResources } from './quick-intake'
import { effectiveDeliveryScope, requiresTracking, type DeliveryScope } from './delivery-scope'
import type { CrossReviewMode, WorkflowPreset } from './workflow-preset'

export const workflowStageStatuses = ['idle', 'in_progress', 'done', 'skipped'] as const
export type WorkflowStageStatus = (typeof workflowStageStatuses)[number]
export type WorkflowStageRecord = {
  status: WorkflowStageStatus
  updatedAt?: string
  runCount?: number
}
export type WorkflowStages = Record<string, WorkflowStageRecord>

export const standardMainTrackStages = [
  'prd_design_review',
  'tech_design',
  'implement',
  'feature_test',
  'ui_acceptance',
  'fact_audit',
  'review_deliver'
] as const
export const standardTrackingTrackStages = [
  'tracking_review',
  'tracking_implement',
  'tracking_verify'
] as const
export const workflowStageIds = {
  standard: [...standardMainTrackStages, ...standardTrackingTrackStages],
  release: releaseStages,
  quick_fix: ['implement', 'verify', 'review_deliver']
} as const satisfies Record<WorkflowPreset, readonly WorkflowStageId[]>
export function autoPilotStages(item: StageContext): readonly WorkflowStageId[] {
  return item.workflowPreset === 'release' ? [] : mainTrackStages(item)
}

export function hasLegacyMainTrackWithoutFeatureTest(records?: WorkflowStages): boolean {
  if (!records || records.feature_test) {
    return false
  }
  return (
    ['in_progress', 'done', 'skipped'].includes(records.ui_acceptance?.status ?? '') ||
    ['in_progress', 'done', 'skipped'].includes(records.review_deliver?.status ?? '')
  )
}

type StageContext = {
  workflowPreset?: WorkflowPreset
  workflowStages?: WorkflowStages
  deliveryScope?: DeliveryScope
  repos?: readonly string[]
}

export function hasWorkFactAudit({
  workflowPreset = 'standard',
  workflowStages: records,
  deliveryScope,
  repos
}: StageContext) {
  if (workflowPreset !== 'standard' || deliveryScope === 'server') {
    return false
  }
  const audit = records?.fact_audit
  if (
    !audit &&
    ['in_progress', 'done', 'skipped'].includes(records?.review_deliver?.status ?? '')
  ) {
    return false
  }
  return (
    deliveryScope !== 'custom' ||
    (audit !== undefined && audit.status !== 'idle') ||
    !!repos?.some((name) => name.toLowerCase() === 'mobile')
  )
}

export function mainTrackStages(item: StageContext): readonly WorkflowStageId[] {
  const preset = item.workflowPreset ?? 'standard'
  if (preset !== 'standard') {
    return workflowStageIds[preset]
  }
  return standardMainTrackStages.filter(
    (id) =>
      (id !== 'feature_test' || !hasLegacyMainTrackWithoutFeatureTest(item.workflowStages)) &&
      (id !== 'fact_audit' || hasWorkFactAudit(item))
  )
}

export function visibleWorkStages(item: StageContext): readonly WorkflowStageId[] {
  return [...mainTrackStages(item), ...trackingTrackStages(item.workflowPreset ?? 'standard')]
}

export function trackingTrackStages(preset: WorkflowPreset) {
  return preset === 'standard' ? standardTrackingTrackStages : ([] as const)
}
export function isTrackingTrackStage(stage: WorkflowStageId) {
  return standardTrackingTrackStages.some((id) => id === stage)
}
export function isTrackingTrackSkipped(records?: WorkflowStages) {
  return standardTrackingTrackStages.every((id) => records?.[id]?.status === 'skipped')
}
export function hasTrackingProgress(records?: WorkflowStages) {
  return standardTrackingTrackStages.some((id) => {
    const status = records?.[id]?.status
    return status === 'done' || status === 'in_progress'
  })
}
export function incompleteTrackingStages(records?: WorkflowStages) {
  return standardTrackingTrackStages.filter((id) => records?.[id]?.status !== 'done')
}
export function isTrackingTrackSettled(records?: WorkflowStages) {
  return isTrackingTrackSkipped(records) || !incompleteTrackingStages(records).length
}

export function trackingApplies({ deliveryScope, workflowStages }: StageContext) {
  return (
    deliveryScope !== 'server' &&
    (deliveryScope !== 'custom' || hasTrackingProgress(workflowStages)) &&
    !isTrackingTrackSkipped(workflowStages)
  )
}

export function stageRunBlocker(item: StageContext, stage?: WorkflowStageId) {
  if (stage !== 'fact_audit' || (item.workflowPreset ?? 'standard') !== 'standard') {
    return
  }
  if (!hasWorkFactAudit(item)) {
    return 'hidden'
  }
  const feature = item.workflowStages?.implement?.status !== 'done'
  const tracking =
    trackingApplies(item) && item.workflowStages?.tracking_implement?.status !== 'done'
  if (feature) {
    return tracking ? 'both' : 'implement'
  }
  return tracking ? 'tracking_implement' : undefined
}

export function stageRunHint(
  item: StageContext,
  stage: WorkflowStageId | undefined,
  t: (key: string, fallback: string) => string
) {
  switch (stageRunBlocker(item, stage)) {
    case 'both':
      return t(
        'workBoard.stages.needBoth',
        'Finish feature implementation, then finish or skip tracking.'
      )
    case 'implement':
      return t('workBoard.stages.needFeature', 'Finish feature implementation first.')
    case 'tracking_implement':
      return t('workBoard.stages.needTracking', 'Finish tracking implementation or skip tracking.')
    case 'hidden':
    case undefined:
      return ''
  }
}

export function standardProgress(item: StageContext, feature: string, tracking: string) {
  const progress = (ids: readonly WorkflowStageId[]) =>
    `${ids.filter((id) => ['done', 'skipped'].includes(item.workflowStages?.[id]?.status ?? 'idle')).length}/${ids.length}`
  const main = `${feature} ${progress(mainTrackStages(item))}`
  return trackingApplies(item)
    ? `${main} · ${tracking} ${progress(standardTrackingTrackStages)}`
    : main
}

type StagedWork = StageContext & { workflowStages: WorkflowStages }

export function activeWorkStages(item: StagedWork): WorkflowStageId[] {
  return visibleWorkStages(item).filter((id) => item.workflowStages[id]?.status === 'in_progress')
}

export function nextWorkStage(item: StagedWork, stages?: readonly WorkflowStageId[]) {
  const visible = visibleWorkStages(item)
  const ids = stages ? stages.filter((id) => visible.includes(id)) : visible
  if (ids.some((id) => item.workflowStages[id]?.status === 'in_progress')) {
    return undefined
  }
  const next = ids.find((id) => (item.workflowStages[id]?.status ?? 'idle') === 'idle')
  return next ? { next } : undefined
}

export function currentWorkStage(item: StagedWork) {
  // 单阶段调用方沿用最近一次启动的阶段。
  return activeWorkStages(item).sort((a, b) =>
    (item.workflowStages[b].updatedAt ?? '').localeCompare(item.workflowStages[a].updatedAt ?? '')
  )[0]
}

const reviewModeNames = {
  auto: '按工作区规则按需复核',
  required: '必须独立交叉复核',
  off: '豁免独立交叉复核'
}

type AutoPilotItem = {
  groupName?: string | null
  title?: string
  description?: string
  contextSyncWarning?: string
  directDirectory?: boolean
  identifier: string
  workflowPreset: WorkflowPreset
  deliveryScope?: DeliveryScope
  workflowStages?: WorkflowStages
  repos?: readonly string[]
  autoPilotUntil?: WorkflowStageId | null
}

const isMobile = (repo: { name: string }) => repo.name.toLowerCase() === 'mobile'
export function shouldUseMobileWorkflow(
  repositories?: { name: string }[],
  scope?: DeliveryScope,
  startedMobileWorkflow?: boolean
) {
  if (scope === 'server') {
    return false
  }
  if (scope !== 'custom' && startedMobileWorkflow !== undefined) {
    return startedMobileWorkflow
  }
  return repositories?.length ? repositories.some(isMobile) : scope !== 'custom'
}

type StageRepo = { name: string; status?: string }

export function trackingSourceHint(sourcePath?: string, repos?: StageRepo[]) {
  const repo = repos?.find((r) => r.name.toLowerCase() === 'tracking')
  const ready = repo && (repo.status ?? 'ready') === 'ready'
  return sourcePath && !ready
    ? `本地 tracking 源仓仅供只读检索最新 main 的 YAML：\`${sourcePath}\`。如需修改或提 PR，先按 manage-work-items 将 tracking 仓加入工作区并等待 ready。`
    : ''
}

export function autoPilotInstruction(
  item: AutoPilotItem,
  mediaPrep?: boolean,
  mobileWorkflow?: boolean,
  repositories?: StageRepo[]
) {
  if (!item.autoPilotUntil) {
    return ''
  }
  const scope = effectiveDeliveryScope(item.deliveryScope, repositories)
  const mobile = shouldUseMobileWorkflow(repositories, scope, mobileWorkflow)
  const main = autoPilotStages({ ...item, repos: repositories?.map((r) => r.name) ?? item.repos })
  const workFact = item.workflowPreset === 'standard' && main.includes('fact_audit')
  const auditStatus = item.workflowStages?.fact_audit?.status ?? 'idle'
  const auditPending = workFact && auditStatus === 'idle'
  return [
    stageScope(scope, item.groupName),
    item.workflowPreset === 'standard' &&
      requiresTracking(scope) &&
      '自动驾驶沿功能主轨顺序推进。埋点子轨可独立推进，写入须遵守同一工作树的并行限制。',
    !main.includes(item.autoPilotUntil)
      ? `历史截止阶段 ${item.autoPilotUntil} 不在当前主轨，请暂停并等待用户重新选择主轨截止阶段。`
      : `自动驾驶至 ${item.autoPilotUntil}（含该阶段）。仅对检查通过的主轨阶段运行 \`orca work stage set ${item.identifier} <stageId> done\`。`,
    `推进前读取 \`orca work get ${item.identifier} --json\` 核对最新目标、交付范围、预设和进度。范围变化时暂停，等用户确认后再调整指令。关闭自动驾驶、Work 已结束或已到达截止阶段时立即停止。按顺序跳过 done 和 skipped，在截止阶段以内将下一阶段标为 in_progress 并执行其指令。阶段顺序与要求如下：`,
    quickFixChecks({ ...item, deliveryScope: scope }, mobile),
    workFact &&
      `推进到 fact_audit 时先读最新状态。done 或 skipped 继续，in_progress 等待核对结果，idle 时重新核实 implement 为 done，埋点适用时还须 tracking_implement 为 done（整轨 skipped 或 custom 未开展埋点时免查埋点）。缺项立即暂停并说明缺少功能开发或埋点开发。启动此步必须用 orca work stage run ${item.identifier} fact_audit --json 启动，执行返回的指令，禁止用 stage set 绕过检查。已启动的阶段不要重复启动。`,
    ...main.map((id) => {
      if (id === 'fact_audit' && !auditPending) {
        return `- fact_audit：${auditStatus}，以最新进度为准，不重复启动。`
      }
      return `- ${id}：${stageAction(scope, id, mediaPrep, mobile, item.workflowPreset, workFact).replaceAll('<WORK-ID>', item.identifier)}`
    }),
    stageCollaboration,
    '强制刹车红线：功能测试、复核或验收未通过时不得自动推进到下一阶段。',
    item.workflowPreset === 'standard' &&
      requiresTracking(scope) &&
      '进入 review_deliver（复核与交付）前，若埋点子轨既未全部 done，也未标记无埋点（全部 skipped），必须立即暂停等待用户决定。',
    scope === 'custom'
      ? `收尾前可用 \`orca work delivery set ${item.identifier} ...\` 填写所选仓库的 PR、复核结论、验证结果与风险。`
      : scope === 'server'
        ? `收尾前可用 \`orca work delivery set ${item.identifier} ...\` 填写服务端 PR、复核结论、PPE 验证结果与风险。`
        : `收尾前可用 \`orca work delivery set ${item.identifier} ...\` 填写 PR 链接、独立复核结论、UI 与埋点验收摘要及风险。`
  ]
    .filter(Boolean)
    .join('\n')
}

export function workflowStageInstruction(
  item: AutoPilotItem & {
    title: string
    description: string
    crossReviewMode: CrossReviewMode
    workspaceId?: string | null
  },
  stage: WorkflowStageId,
  workspace?: {
    hasMediaPrep?: boolean
    branchName?: string
    agentsError?: string | null
    workspaceAvailable?: boolean
    repositories: StageRepo[]
    resources?: { name: string; url: string }[]
  } | null,
  tracking?: { sourcePath?: string; error?: string; mobileWorkflow?: boolean }
): string {
  if (item.workflowPreset === 'release') {
    return releaseInstruction(item, stage)
  }
  const scope = effectiveDeliveryScope(item.deliveryScope, workspace?.repositories)
  const mobileWorkflow = shouldUseMobileWorkflow(
    workspace?.repositories,
    scope,
    tracking?.mobileWorkflow
  )
  const workFact = hasWorkFactAudit({
    ...item,
    repos: workspace?.repositories.map((r) => r.name) ?? item.repos
  })
  const review = item.workflowStages?.tracking_review
  const checkTracking = requiresTracking(scope) && mobileWorkflow
  const needsTrackingRepo =
    checkTracking && (stage === 'tracking_review' || stage === 'tracking_implement')
  const reviewed = review?.status === 'done' && (review.runCount ?? 0) > 0
  const warnReview =
    checkTracking &&
    stage === 'tracking_implement' &&
    item.workflowPreset === 'standard' &&
    !reviewed
  const missing =
    scope === 'fullstack' && workspace && !item.directDirectory
      ? ['platform', 'mobile'].filter(
          (name) => !workspace.repositories.some((repo) => repo.name.toLowerCase() === name)
        )
      : []
  const body = item.description.trim()
  const resources = workStageResources(body, workspace?.resources ?? [])
  const managed =
    workspace?.branchName &&
    !item.directDirectory &&
    !item.contextSyncWarning &&
    !workspace.agentsError &&
    workspace.workspaceAvailable !== false
  const [name] = instructions[stage]
  const title = item.workflowPreset === 'quick_fix' && stage === 'review_deliver' ? '交付' : name
  return [
    `执行 ${item.identifier}「${item.title}」的「${title}」阶段。`,
    stage === 'review_deliver' &&
      item.workflowPreset === 'standard' &&
      requiresTracking(scope) &&
      !isTrackingTrackSettled(item.workflowStages) &&
      `⚠️ 埋点子轨未完结：${incompleteTrackingStages(item.workflowStages)
        .map((id) => `${instructions[id][0]}(${item.workflowStages?.[id]?.status ?? 'idle'})`)
        .join('、')}。先补齐埋点，或经用户明确确认「本次先交付功能、埋点后续补」后才可交付。`,
    warnReview &&
      `注意：前序「埋点评审（tracking_review）」未实际执行或未完成（status=${review?.status ?? '未记录'}，runCount=${review?.runCount ?? 0}）。开工派工前务必先按业务/页面关键词实查 tracking 仓最新 main（勿只按当前版本号），确认是否已有定稿 YAML 需要一并接线。`,
    needsTrackingRepo &&
      !item.workspaceId &&
      !item.directDirectory &&
      '请先通过 manage-work-items 准备含 mobile 和 tracking 的托管工作区。',
    needsTrackingRepo &&
      tracking?.error &&
      `注意：tracking 仓未就绪（${tracking.error}）。请排查原因并恢复工作区，或先只读核查本地 tracking 源仓。`,
    needsTrackingRepo && trackingSourceHint(tracking?.sourcePath, workspace?.repositories),
    managed && body.length > 1200
      ? `需求摘要：${body.slice(0, 240)}…\n开始前用 orca work get ${item.identifier} --json 或工作区 AGENTS.md 读取最新完整正文。若均不可读，请暂停并请用户提供全文。`
      : body && `需求正文\n${body}`,
    resources.length && `资料链接\n${resources.map((r) => `${r.name} ${r.url}`).join('\n')}`,
    workspace?.repositories.length &&
      `工作区仓库：${workspace.repositories.map((r) => r.name).join('、')}`,
    `交叉复核：${reviewModeNames[item.crossReviewMode]}（${item.crossReviewMode}）。`,
    !item.autoPilotUntil && stageScope(scope, item.groupName, stage),
    missing.length &&
      `当前工作区缺少 ${missing.join('、')} 仓库，请先按 manage-work-items 补加并等待 ready 后再修改。`,
    stageAction(
      scope,
      stage,
      workspace?.hasMediaPrep,
      mobileWorkflow,
      item.workflowPreset,
      workFact
    ).replaceAll('<WORK-ID>', item.identifier),
    !item.autoPilotUntil && quickFixChecks({ ...item, deliveryScope: scope }, mobileWorkflow),
    autoPilotInstruction(item, workspace?.hasMediaPrep, mobileWorkflow, workspace?.repositories) ||
      stageCollaboration,
    stage === 'tracking_review' && requiresTracking(scope)
      ? `注意：提 PR 不代表埋点评审完成（仍需 DA review 并合入 PR）。未经用户明确指示「完成」，禁止自动运行 \`orca work stage set ${item.identifier} tracking_review done\`；提完 PR 后保持 in_progress，向用户汇报 PR 链接并等待 review 与 merge。`
      : `本阶段实际完成且检查通过后可用 \`orca work stage set ${item.identifier} ${stage} done\` 更新进度。跳过的阶段保留 skipped。`
  ]
    .filter(Boolean)
    .join('\n\n')
}
