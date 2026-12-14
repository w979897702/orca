import { normalizeDeliveryScope, scopeBoundary, type DeliveryScope } from './delivery-scope'
import type { CrossReviewMode, WorkflowPreset } from './workflow-preset'

export const workflowStageStatuses = ['idle', 'in_progress', 'done', 'skipped'] as const
export type WorkflowStageStatus = (typeof workflowStageStatuses)[number]
export type WorkflowStageRecord = {
  status: WorkflowStageStatus
  updatedAt?: string
  runCount?: number
}
export type WorkflowStages = Record<string, WorkflowStageRecord>

const instructions = {
  prd_design_review: [
    'PRD / 设计评审',
    '使用 review-prd 核对 PRD、设计稿、已有实现和验收条件。需要产品决定的取舍用 grilling 逐项确认。'
  ],
  tracking_review: [
    '埋点评审',
    '使用 client-tracking-spec-review 核对埋点需求与现有事件契约，列出触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。'
  ],
  tech_design: [
    '技术方案',
    '使用 technical-design 编写方案，核对接口、影响范围和验证路径。遇到关键取舍用 grilling 确认。'
  ],
  implement: [
    '开发实现',
    '按工作区 AGENTS.md 的 code 路由派工，提供已确认的实现范围和验收要点，由实现会话修改代码并完成项目检查。'
  ],
  ui_acceptance: [
    'UI 验收',
    '按工作区 AGENTS.md 的 ui_acceptance 路由使用 ui-acceptance，对照 PRD 和设计稿验证实际界面的布局、文案与交互，记录截图和结论。'
  ],
  tracking_verify: [
    '埋点验收',
    '按工作区 AGENTS.md 的 tracking_verify 路由派工，使用 orbit-tracking 核对实际事件、参数、顺序和重复上报。'
  ],
  review_deliver: [
    '复核与交付',
    '按当前交叉复核模式使用 orchestration 组织需要的独立复核，交付本次改动、验证证据与未决项。'
  ],
  verify: [
    '验证验收',
    '按改动范围运行项目检查并从正常入口验证。界面改动使用 ui-acceptance，涉及埋点时使用 orbit-tracking。'
  ]
} as const
export type WorkflowStageId = keyof typeof instructions
export const workflowStageIds = {
  standard: [
    'prd_design_review',
    'tracking_review',
    'tech_design',
    'implement',
    'ui_acceptance',
    'tracking_verify',
    'review_deliver'
  ],
  quick_fix: ['implement', 'verify', 'review_deliver']
} as const satisfies Record<WorkflowPreset, readonly WorkflowStageId[]>

export function currentWorkStage(item: {
  workflowPreset: WorkflowPreset
  workflowStages: WorkflowStages
}) {
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  // 多个阶段同时运行时，展示最近一次启动的阶段。
  return stages
    .filter((id) => item.workflowStages[id]?.status === 'in_progress')
    .sort((a, b) =>
      (item.workflowStages[b].updatedAt ?? '').localeCompare(item.workflowStages[a].updatedAt ?? '')
    )[0]
}

const reviewModeNames = {
  auto: '按工作区规则按需复核',
  required: '必须独立交叉复核',
  off: '豁免独立交叉复核'
}

type AutoPilotItem = {
  title?: string
  description?: string
  contextSyncWarning?: string
  directDirectory?: boolean
  identifier: string
  workflowPreset: WorkflowPreset
  deliveryScope?: DeliveryScope
  autoPilotUntil?: WorkflowStageId | null
}

const serverChecks = '核对服务端日志、指标和事件，在 PPE 联调验证，检查 DB、配置与回滚方案。'
const serverSkip = `仅服务端改动通常无需端侧 UI 或客户端埋点验收，可按需直接跳过并标为 skipped。${serverChecks}`
const scopedActions: Record<DeliveryScope, Partial<Record<WorkflowStageId, string>>> = {
  client: {
    tech_design:
      '仅交付《客户端技术方案》，从消费方明确接口诉求、缺省语义与对端依赖，不写服务端 DDL、RPC 或部署方案。',
    implement:
      '仅改客户端仓库（如 mobile），platform 仅限只读核对接口，禁止修改。接口未就绪时先用 orbit-mock 开发，验收前切回真实 PPE 复验。',
    review_deliver: '提交客户端 PR。'
  },
  fullstack: {
    tech_design:
      '分别交付《服务端技术方案》和《客户端技术方案》，对齐 IDL 协议与联调时点，数据库变更单独请用户确认。',
    tracking_review: '一并评审客户端和服务端埋点、服务端下发字段，约定 PPE 路由和双通道联调时点。',
    implement:
      '先在 idl / platform 实现服务端，通过 deploy-man 部署 PPE，冻结 IDL 后再由 Android 和 iOS 接入真实 PPE 联调。必要时先用 orbit-mock 并行开发，验收前必须切回真实 PPE。数据库变更须单独先获用户确认。',
    ui_acceptance: '验收前必须切回真实 PPE，验证 Android 和 iOS 的界面与交互。',
    tracking_verify:
      '确认 PPE 路由后联调两端埋点和服务端下发字段，校验 Firebase 和 Self-Hosted ODS 双通道。',
    review_deliver:
      '客户端和服务端 PR 均须齐备，写明服务端先上线、兼容旧版客户端、再发布新版客户端的顺序。'
  },
  server: {
    tech_design: '仅交付《服务端技术方案》，包含 API/RPC IDL 提案、持久化、幂等、部署与回滚。',
    implement:
      '仅在 platform / idl 开发，数据库变更须单独先获用户确认，通过 deploy-man 部署 PPE 并联调验证。',
    review_deliver: '提交服务端 PR 和 DB、配置、回滚清单。'
  }
}

export function shouldUseMobileWorkflow(repositories?: { name: string }[]) {
  return !repositories?.length || repositories.some((repo) => repo.name.toLowerCase() === 'mobile')
}

type StageRepo = { name: string; status?: string }

export function trackingSourceHint(sourcePath?: string, repos?: StageRepo[]) {
  const repo = repos?.find((r) => r.name.toLowerCase() === 'tracking')
  const ready = repo && (repo.status ?? 'ready') === 'ready'
  return sourcePath && !ready
    ? `本地 tracking 源仓仅供只读检索最新 main 的 YAML：\`${sourcePath}\`。如需修改或提 PR，先按 manage-work-items 将 tracking 仓加入工作区并等待 ready。`
    : ''
}

function stageAction(
  scope: DeliveryScope,
  stage: WorkflowStageId,
  mediaPrep?: boolean,
  mobile?: boolean
) {
  const action = scopedActions[scope][stage]
  if (scope === 'server') {
    if (stage === 'verify') {
      return serverChecks
    }
    if (stage === 'tracking_review' || stage === 'ui_acceptance' || stage === 'tracking_verify') {
      return serverSkip
    }
  }
  const base = baseAction(stage, mediaPrep, scope !== 'server' && (mobile || scope === 'fullstack'))
  if (scope === 'client' && stage === 'tracking_review' && !mobile) {
    return `${base}后端或数仓未就绪的部分标记 [PENDING_SERVER]，冻结客户端串联 ID 与端侧字段。`
  }
  return base + (action ?? '')
}

function baseAction(stage: WorkflowStageId, mediaPrep?: boolean, mobileWorkflow?: boolean) {
  if (mobileWorkflow) {
    if (stage === 'tracking_review') {
      return [
        '有 DA 指标提需或草稿 YAML 时，按《研发与 DA 埋点协作指南》执行。',
        '先在 mobile 仓用 da-metrics-tracking-design 核查 Android、iOS 代码和 Proto 现状，生成需求初审交互板 docs/reviews/<版本>/<需求>_da_review.html。本步不改 tracking 仓，由研发与 DA 在交互板上确认方案并导出评审结论 Markdown。',
        '拿到评审结论 Markdown 后，再用 da-metrics-tracking-design 将定稿 YAML 写入 tracking 仓。数仓或后端未就绪的部分在 notes 中标记 [PENDING_SERVER]，客户端串联 ID 和端侧字段必须冻结。校验通过后，导出 YAML 可视化预览页并创建 PR。',
        '无独立 DA 提需、仅有 PRD 内埋点或纯客户端事件时，用 client-tracking-spec-review 核对事件契约，包括触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。'
      ].join('\n')
    }
    if (stage === 'implement') {
      return [
        '开工派工前必须实查本地 tracking 仓最新 main，按业务、模块和页面关键词跨版本检索 YAML，禁止只搜当前版本号目录或凭历史记录、旧印象跳过。',
        '查到对应定稿 YAML（ready 或已合入的 spec）时，必须将 Android（android-tracking-dsl-v2）和 iOS（ios-tracking-dsl-v2）双端埋点接线纳入本次 implement 派工。',
        '只有实查确认无对应定稿 YAML 或用户明确豁免，才允许在未接埋点时将 implement 标为 done。无法核查时不得视为无定稿。',
        `${instructions.implement[1]}遵循个人规则，不新增单测。`
      ].join('\n')
    }
    if (stage === 'tracking_verify') {
      return '按工作区 AGENTS.md 的 tracking_verify 路由派工，用 orbit-tracking 抓包，iOS 抓包结果经 adapt_ios_capture.py 适配。对照 tracking 仓定稿 YAML，在 Firebase 和 Self-Hosted ODS 两个通道分别跑通 cli.py verify，核对实际事件、参数、顺序与重复上报情况。'
    }
  }
  const hint =
    mediaPrep && (stage === 'prd_design_review' || stage === 'ui_acceptance')
      ? '大图或录屏优先用 media-prep 生成轻量版或关键帧供 AI 审阅，保留高清原件用于人工验收。'
      : ''
  const factAudit =
    mobileWorkflow && stage === 'review_deliver'
      ? '交付前必须按 mobile-fact-audit Skill（--mode work）核对本次改动是否符合对应 FACT、Android/iOS 双端实现及双端 FACT 是否一致，并在交付摘要中写明核对结论。'
      : ''
  return instructions[stage][1] + hint + factAudit
}

export function quickFixChecks(item: AutoPilotItem, mobile?: boolean) {
  if (item.workflowPreset !== 'quick_fix') {
    return ''
  }
  if (item.deliveryScope === 'server') {
    return serverChecks
  }
  const fullstack = item.deliveryScope === 'fullstack'
  if (
    !fullstack &&
    !mobile &&
    !/埋点|tracking|ODS|Firebase|analytics/i.test([item.title, item.description].join(' '))
  ) {
    return ''
  }
  const audit =
    fullstack || mobile
      ? '端上改动按 mobile-fact-audit --mode work 核对双端实现与 FACT，交付时记录结论。'
      : ''
  return `${
    fullstack ? `${serverChecks}客户端接真实 PPE 联调。` : ''
  }按影响补检：涉及埋点时核对触发时机、字段、顺序与去重，分别自查 Firebase 和 Self-Hosted ODS。${audit}`
}

export function autoPilotInstruction(
  item: AutoPilotItem,
  mediaPrep?: boolean,
  mobileWorkflow = true
) {
  if (!item.autoPilotUntil) {
    return ''
  }
  const scope = normalizeDeliveryScope(item.deliveryScope)
  return [
    `交付范围：${scopeBoundary[scope]}`,
    `自动驾驶至 ${item.autoPilotUntil}（含该阶段）。每一阶段检查通过后运行 \`orca work stage set ${item.identifier} <stageId> done\`。`,
    `推进前读取 \`orca work get ${item.identifier} --json\` 核对最新目标、交付范围、预设和进度。范围变化时先按最新边界调整指令。关闭自动驾驶、Work 已结束或已到达截止阶段时立即停止。按顺序跳过 done 和 skipped，在截止阶段以内将下一阶段标为 in_progress 并执行其指令。阶段顺序与要求如下：`,
    quickFixChecks(item, mobileWorkflow),
    ...workflowStageIds[item.workflowPreset].map(
      (id) => `- ${id}：${stageAction(scope, id, mediaPrep, mobileWorkflow)}`
    ),
    '强制刹车红线：遇到以下任一情况，立即暂停并等待用户决定：① 需要用户做关键方案取舍；② 独立交叉复核未通过或打回超过 2 轮；③ UI 或埋点验收发现差异或失败；④ 准备执行 git merge、提 PR 合入、数据库变更，或需要用户协助登录。',
    scope === 'server'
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
    workflowStages?: WorkflowStages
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
  const mobileWorkflow =
    tracking?.mobileWorkflow ?? shouldUseMobileWorkflow(workspace?.repositories)
  const scope = normalizeDeliveryScope(item.deliveryScope)
  const review = item.workflowStages?.tracking_review
  const checkTracking = scope !== 'server' && mobileWorkflow
  const reviewed = review?.status === 'done' && (review.runCount ?? 0) > 0
  const warnReview =
    checkTracking && stage === 'implement' && item.workflowPreset === 'standard' && !reviewed
  const missing =
    scope === 'fullstack' && workspace && !item.directDirectory
      ? ['platform', 'mobile'].filter(
          (name) => !workspace.repositories.some((repo) => repo.name.toLowerCase() === name)
        )
      : []
  const body = item.description.trim()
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
    warnReview &&
      `注意：前序「埋点评审（tracking_review）」未实际执行或未完成（status=${review?.status ?? '未记录'}，runCount=${review?.runCount ?? 0}）。开工派工前务必先按业务/页面关键词实查 tracking 仓最新 main（勿只按当前版本号），确认是否已有定稿 YAML 需要一并接线。`,
    checkTracking &&
      stage === 'tracking_review' &&
      !item.workspaceId &&
      !item.directDirectory &&
      '请先通过 manage-work-items 准备含 mobile 和 tracking 的托管工作区。',
    tracking?.error &&
      `注意：tracking 仓未就绪（${tracking.error}）。请排查原因并恢复工作区，或先只读核查本地 tracking 源仓。`,
    checkTracking &&
      (stage === 'tracking_review' || stage === 'implement') &&
      trackingSourceHint(tracking?.sourcePath, workspace?.repositories),
    managed && body.length > 1200
      ? `需求摘要：${body.slice(0, 240)}…\n开始前用 orca work get ${item.identifier} --json 或工作区 AGENTS.md 读取最新完整正文。若均不可读，请暂停并请用户提供全文。`
      : body && `需求正文\n${body}`,
    workspace?.resources?.length &&
      `资料链接\n${workspace.resources.map((r) => `${r.name} ${r.url}`).join('\n')}`,
    workspace?.repositories.length &&
      `工作区仓库：${workspace.repositories.map((r) => r.name).join('、')}`,
    `交叉复核：${reviewModeNames[item.crossReviewMode]}（${item.crossReviewMode}）。`,
    !item.autoPilotUntil && `交付范围：${scopeBoundary[scope]}`,
    missing.length &&
      `当前工作区缺少 ${missing.join('、')} 仓库，请先按 manage-work-items 补加并等待 ready 后再修改。`,
    stageAction(scope, stage, workspace?.hasMediaPrep, mobileWorkflow),
    !item.autoPilotUntil && quickFixChecks(item, mobileWorkflow),
    autoPilotInstruction(item, workspace?.hasMediaPrep, mobileWorkflow),
    `本阶段完成后可用 \`orca work stage set ${item.identifier} ${stage} done\` 更新进度。`
  ]
    .filter(Boolean)
    .join('\n\n')
}
