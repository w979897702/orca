import type { WorkflowPreset } from './workflow-preset'
import { scopeBoundary, type DeliveryScope } from './delivery-scope'
import { normalizeVersionKey } from './release-calendar'

export const stageCollaboration = [
  '- 派工写明工作树路径、可改目录、共享文件及契约归属、验证证据和提交推进权限。续派补目标、已验 commit、后续改动及未授权操作。',
  '- 独立只读可并行。同树不按平台并写，须先定契约、隔离目录并由一人管共享文件、暂存和提交。',
  '- worker_done succeeded 仅指已执行。主控确认复核、验收通过才放行。验收、复验注明 commit、工作树状态或构建版本，变更后复验受影响部分。',
  '- 独立交叉复核未通过、测试或检查失败、UI 或埋点验收发现差异，须有本阶段写入授权及 PRD、Figma、埋点 YAML、契约或检查依据，才交原实现者按范围修复，附复现条件、期望、证据、版本。原评审或验收方复验。仅验收时只报告。',
  '- 每阶段最多返工 2 轮，记轮次、版本、复验结论及遗留项。两轮未过或复发无新证据等用户决定。',
  '- 方案歧义、关键方案取舍、范围变化及数据库变更、git merge、PR 合入前等用户决定。回填 --pr 或 --risk 前读最新交付单合并原记录。',
  '- 仅当前设备无可用账号或需人工验证时，暂停请用户协助登录。'
].join('\n')

export const deviceHandoff =
  '验收保留可续派会话 ID，回报设备保留原因和模拟器启动者。主控确认已 push 且无需等待确认或复验后优先续派原持有人 release。断连或结果未知先查 orca work simulator status（不传平台查双端），仅确认原会话已停止且可归还时主控精确 reclaim。'

export const prReview =
  '复核模式仅控制提 PR 前的预审。每次提 PR 或推送实质修复后，主控须并行新开 Gemini、Codex 独立只读会话交叉复核该 PR 最新 diff，禁止原编码会话自审。主控汇总双方结论，阻断项须修复并复验。双方均无阻断才可标复核通过、交付或合入。'
export const trackingReviewStatus =
  '提 PR 后保持 in_progress，禁止自动完成。经 DA review、合入和用户明确确认（含手动完成）才可标 done。'
export const trackingReviewCompletion = prReview + trackingReviewStatus

const designWikiCheck =
  '设计前按 work-wiki Skill 只读查阅相关历史主题页和跨仓契约，避免与既有约束冲突（未命中跳过，以最新代码和事实源为准）。'
export const registerDesign =
  '创建或更新飞书技术方案后必须立即运行 `orca work resource add <WORK-ID> --name "<文档标题>" --url "<飞书链接>"`。全栈分别登记客户端和服务端方案。'
const serverTests = '修改服务端代码（如 platform）时须同步编写或补齐对应测试用例并运行通过。'
const clientTests = '客户端和前端不新增单测。'
export const testPolicy = {
  server: serverTests,
  client: clientTests,
  fullstack: serverTests + clientTests,
  custom: serverTests + clientTests
} satisfies Record<DeliveryScope, string>

export function versionPpeName(groupName?: string | null) {
  const version = normalizeVersionKey(groupName ?? '')
  return version ? `ppe-${version}` : null
}

export function stageScope(
  scope: DeliveryScope,
  groupName?: string | null,
  stage?: WorkflowStageId
) {
  const boundary = `交付范围：${scopeBoundary[scope]}`
  if (
    scope === 'custom' ||
    stage === 'prd_design_review' ||
    stage === 'tech_design' ||
    stage === 'review_deliver'
  ) {
    return boundary
  }
  const name = versionPpeName(groupName)
  const hint = name ? `（本版本预计为 \`${name}\`）` : ''
  return `${boundary}\n同版本需求默认共用一个 PPE，通常按 \`ppe-<去点版本号>\` 命名${hint}。部署、联调或验收前先核对集群，复用该版本已有的 PPE，仅专项隔离时才另建。只操作本需求涉及的服务，覆盖前确认不影响其他需求。严禁擅自执行 \`deploy-man env delete\` 或不带 \`--selector\` 重启或删除整个 namespace 的 Pod。`
}

export const featureChecklist =
  '测试前用 `orca work resource list <WORK-ID>` 查 PRD 和技术方案。用真实构建在版本共用 PPE 逐条执行已确认的「验收与走查清单」，覆盖核心流程、边界异常和回归。记录构建版本或 commit、逐条证据（截图、录屏、抓包或服务端日志）和未通过项。'

export const releaseRepositoryHint =
  '源仓只读。需要构建或经确认修改代码、FACT 时，主控先用 orca work repo list <WORK-ID> --full --json 核对仓库，再用 orca work repo add <WORK-ID> --repository-id <ID> --base-branch <版本分支> --json 领入 mobile，等待 ready 后只在返回的工作树内操作。'
export const releaseSkills = {
  fact: 'mobile-fact-audit',
  regression: 'release-pre-review-regression',
  review: 'release-data-review'
} as const
const reviewSkill = `用 ${releaseSkills.review} Skill 做版本复盘，无需领仓或设备。`
export const instructions = {
  fact_audit: [
    'FACT 核对',
    `用 ${releaseSkills.fact} Skill 按 release 模式只读核对版本分支和双端实现，先输出体检表，等用户确认再修复。`
  ],
  pre_review_regression: [
    '提审前回归',
    `用 ${releaseSkills.regression} Skill 汇聚版本改动，领取设备，核验 Android 和 iOS 的版本与构建类型，只用 Release 包实机回归并截图或录屏留证，禁止用 Debug 包替代。`
  ],
  data_review_t1: [
    'T+1 数据复盘',
    `${reviewSkill}发版次日核对新功能曝光、触发和核心大盘异常，列出需立即止损的问题。`
  ],
  data_review_t3: ['T+3 数据复盘', `${reviewSkill}核对三日留存和新功能转化，分析异常原因。`],
  data_review_t7: [
    'T+7 数据复盘',
    `${reviewSkill}汇总七日完整周期数据，给出效果结论、局限和后续建议。`
  ],
  prd_design_review: [
    'PRD / 设计评审',
    '评审前按 work-wiki Skill 只读检索 `chenhai-work-wiki/wiki/index.md`，核对相关历史业务决策、跨仓边界和避坑点（未命中跳过，冲突时以最新代码和本次 PRD 为准）。使用 review-prd 核对 PRD、设计稿、已有实现和验收条件。需要产品决定的取舍用 grilling 逐项确认。'
  ],
  tracking_review: [
    '埋点评审',
    `使用 client-tracking-spec-review 核对埋点需求与现有事件契约，列出触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。\n${trackingReviewCompletion}`
  ],
  tech_design: [
    '技术方案',
    `${designWikiCheck}使用 technical-design 编写方案，核对接口、影响范围和验证路径，列出「验收与走查清单」。遇到关键取舍用 grilling 确认。${registerDesign}`
  ],
  implement: [
    '功能开发',
    '按工作区 AGENTS.md 的 code 路由派工，提供已确认的实现范围和验收要点，由实现会话修改代码并完成项目检查。'
  ],
  feature_test: ['功能测试', featureChecklist],
  ui_acceptance: [
    'UI 验收',
    `按工作区 AGENTS.md 的 ui_acceptance 路由使用 ui-acceptance，对照 PRD 和设计稿验证实际界面的布局、文案与交互，记录截图和结论。${deviceHandoff}`
  ],
  tracking_implement: [
    '埋点开发',
    '按工作区 AGENTS.md 的 code 路由派工，依据定稿事件契约接入埋点。'
  ],
  tracking_verify: [
    '埋点验收',
    '按工作区 AGENTS.md 的 tracking_verify 路由派工，使用 orbit-tracking 核对实际事件、参数、顺序和重复上报。'
  ],
  review_deliver: [
    '复核与交付',
    `按工作区规则用 orchestration 派工。${prReview}交付改动、验证证据与未决项。`
  ],
  verify: [
    '验证验收',
    '按改动范围运行项目检查并从正常入口验证。界面改动使用 ui-acceptance，涉及埋点时使用 orbit-tracking。'
  ]
} as const
export type WorkflowStageId = keyof typeof instructions
export const serverChecks = '核对服务端日志、指标和事件，在 PPE 联调验证，检查 DB、配置与回滚方案。'
const serverSkip = `仅服务端改动通常无需端侧 UI 或客户端埋点验收，可按需直接跳过并标为 skipped。${serverChecks}`
const workFactAudit = [
  '按 mobile-fact-audit Skill（--mode work）在当前 Work 的 mobile 工作树执行。先运行 python3 ~/.agents/skills/mobile-fact-audit/scripts/collect_fact_scope.py --mode work --repo "<当前 mobile 工作树路径>" 锁定范围，记录基准、提交及未提交改动。工作树不可用或预检失败时暂停。',
  '按专题并行派只读子代理核对 Android↔iOS、Android→FACT、iOS→FACT、FACT→代码，并核对 docs/releases/<x.y.z>.md。',
  '发现 A 类（FACT 或版本记录缺口）或 B 类（双端实现差异）时，输出分层体检表，列证据、影响和建议，暂停等待用户确认。未经确认不得改仓。确认后派 Codex 修复，复跑预检无告警并复核通过后才可完成。',
  '零阻断直接执行 orca work stage set <WORK-ID> fact_audit done，按当前进度和自动驾驶截止阶段继续，测试、验收和埋点门禁通过后进入 review_deliver。'
].join('')
const verifyWorkFact =
  '交付前核验 fact_audit 已 done 或 skipped，并核对其后新增的 mobile 改动。未完成或改动使 FACT 结论失效时暂停交付，回到 FACT 核对。无需重复全检。'
const mobileFactAudit =
  '交付前必须按 mobile-fact-audit Skill（--mode work）核对本次改动是否符合对应 FACT、Android/iOS 双端实现及双端 FACT 是否一致，并在交付摘要中写明核对结论。'
const optionalTracking = '按所选仓库实际需要执行；无埋点需求时可直接跳过并标为 skipped。'
const scopedActions: Record<DeliveryScope, Partial<Record<WorkflowStageId, string>>> = {
  client: {
    tech_design:
      '仅交付《客户端技术方案》，从消费方明确接口诉求、缺省语义与对端依赖，不写服务端 DDL、RPC 或部署方案。',
    implement:
      '仅改客户端仓库（如 mobile），platform 仅限只读核对接口，禁止修改。接口未就绪时先用 orbit-mock 开发，验收前切回该版本的真实 PPE 复验。',
    review_deliver: '提交客户端 PR。'
  },
  fullstack: {
    tech_design:
      '分别交付《服务端技术方案》和《客户端技术方案》，对齐 IDL 协议与联调时点，数据库变更单独请用户确认。',
    tracking_implement: '一并核对服务端埋点与服务端下发串联字段，验收前切回真实 PPE 联调。',
    tracking_review: '一并评审客户端和服务端埋点、服务端下发字段，约定 PPE 路由和双通道联调时点。',
    implement:
      '先在 idl / platform 实现服务端，通过 deploy-man 将本需求服务部署到该版本的 PPE，冻结 IDL 后再由 Android 和 iOS 接入同一 PPE 联调。必要时先用 orbit-mock 并行开发，验收前必须切回真实 PPE。数据库变更须单独先获用户确认。',
    feature_test:
      '确认本需求服务已通过 deploy-man 部署到该版本的真实 PPE 且路由生效。用 Android 和 iOS 双端走通端到端业务流程，对照接口响应和服务端日志核实结果。',
    ui_acceptance: '验收前必须切回真实 PPE，验证 Android 和 iOS 的界面与交互。',
    tracking_verify:
      '确认 PPE 路由后联调两端埋点和服务端下发字段，校验 Firebase 和 Self-Hosted ODS 双通道。',
    review_deliver:
      '客户端和服务端 PR 均须齐备，写明服务端先上线、兼容旧版客户端、再发布新版客户端的顺序。'
  },
  custom: {
    tech_design: `${designWikiCheck}按当前 Work 关联仓库的架构与规范编写技术方案，明确改动范围、接口或配置影响与验收走查清单，完成后登记飞书方案链接。`,
    implement: '仅修改当前 Work 关联仓库内的代码并完成对应项目的检查与构建，不跨仓修改未关联仓库。',
    feature_test:
      '基于当前 Work 关联仓库的真实运行环境，逐条执行《技术方案》已确认的验收与走查清单，覆盖核心功能、边界异常与回归影响面，记录版本与验证结果。',
    ui_acceptance:
      '涉及界面改动时使用 ui-acceptance 或实际渲染截图核对布局、文案与交互；无界面改动可直接跳过并标为 skipped。',
    tracking_review: optionalTracking,
    tracking_implement: optionalTracking,
    tracking_verify: optionalTracking,
    verify: '按关联仓库规范运行项目检查，从正常入口验证改动和回归影响。',
    review_deliver: '按所选仓库提交对应 PR、复核结论与验证证据。'
  },
  server: {
    tech_design: '仅交付《服务端技术方案》，包含 API/RPC IDL 提案、持久化、幂等、部署与回滚。',
    implement:
      '仅在 platform / idl 开发，数据库变更须单独先获用户确认，通过 deploy-man 将本需求服务部署到该版本的 PPE 并联调验证。',
    review_deliver: '提交服务端 PR 和 DB、配置、回滚清单。'
  }
}

export function customStageAction(stage: WorkflowStageId) {
  return scopedActions.custom[stage]
}

export function stageAction(
  scope: DeliveryScope,
  stage: WorkflowStageId,
  mediaPrep?: boolean,
  mobile?: boolean,
  preset: WorkflowPreset = 'standard',
  workFact = false
) {
  if (preset === 'standard' && stage === 'fact_audit') {
    return workFactAudit
  }
  const action = stageDetails(scope, stage, mediaPrep, mobile)
  if (stage === 'review_deliver') {
    if (preset === 'standard') {
      return action + (workFact ? verifyWorkFact : '')
    }
    if (preset === 'quick_fix' && (scope === 'fullstack' || (scope !== 'server' && mobile))) {
      return action + mobileFactAudit
    }
  }
  if (
    stage === 'implement' ||
    stage === 'feature_test' ||
    stage === 'verify' ||
    (stage === 'tracking_implement' && scope !== 'server')
  ) {
    return action + testPolicy[scope]
  }
  return action
}

function stageDetails(
  scope: DeliveryScope,
  stage: WorkflowStageId,
  mediaPrep?: boolean,
  mobile?: boolean
) {
  const action = scopedActions[scope][stage]
  if (scope === 'custom' && action) {
    const review = stage === 'review_deliver' || stage === 'tracking_review' ? prReview : ''
    return action + review
  }
  if (scope === 'server') {
    if (stage === 'feature_test') {
      return `${featureChecklist}在 PPE 核对接口/RPC 请求与响应、业务状态流转、幂等性、服务端日志、指标和事件，验证 DB 与配置生效情况及回滚预案。`
    }
    if (stage === 'verify') {
      return serverChecks
    }
    if (stage === 'tracking_review') {
      return serverSkip + prReview
    }
    if (
      stage === 'tracking_implement' ||
      stage === 'tracking_verify' ||
      stage === 'ui_acceptance'
    ) {
      return serverSkip
    }
  }
  const base = baseAction(stage, mediaPrep, scope !== 'server' && (mobile || scope === 'fullstack'))
  if (scope === 'client' && stage === 'feature_test') {
    return `${base}从 orbit-mock 切回真实 PPE，在目标设备或模拟器上验证核心流程、空态、失败重试、状态持久化、权限和受影响的已有功能。${mobile ? 'Android 和 iOS 双端均须走通完整业务流程。' : ''}`
  }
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
        '无独立 DA 提需、仅有 PRD 内埋点或纯客户端事件时，用 client-tracking-spec-review 核对事件契约，包括触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。',
        trackingReviewCompletion
      ].join('\n')
    }
    if (stage === 'tracking_implement') {
      return [
        '开工派工前必须实查本地 tracking 仓最新 main，按业务、模块和页面关键词跨版本检索 YAML，禁止只搜当前版本号目录或凭历史记录、旧印象跳过。',
        '查到对应定稿 YAML（ready 或已合入的 spec）时，按工作区 AGENTS.md 的 code 路由派发 Android（android-tracking-dsl-v2）和 iOS（ios-tracking-dsl-v2）双端埋点接线。对应页面或入口代码已存在即可安排接线，无需等待功能开发标为 done。同一工作树内须满足并行写入条件。',
        '只有实查确认无对应定稿 YAML 或用户明确豁免，才允许在未接埋点时将 tracking_implement 标为 done。无法核查时不得视为无定稿。'
      ].join('\n')
    }
    if (stage === 'tracking_verify') {
      return '按工作区 AGENTS.md 的 tracking_verify 路由派工，用 orbit-tracking 抓包，iOS 抓包结果经 adapt_ios_capture.py 适配。对照 tracking 仓定稿 YAML，在 Firebase 和 Self-Hosted ODS 两个通道分别跑通 cli.py verify，核对实际事件、参数、顺序与重复上报情况。'
    }
  }
  if (mobileWorkflow && stage === 'implement') {
    return `${instructions.implement[1]}专注业务功能、UI 与接口联调。`
  }
  const hint =
    mediaPrep && (stage === 'prd_design_review' || stage === 'ui_acceptance')
      ? '大图或录屏优先用 media-prep 生成轻量版或关键帧供 AI 审阅，保留高清原件用于人工验收。'
      : ''
  return instructions[stage][1] + hint
}

export function quickFixChecks(
  item: {
    workflowPreset: WorkflowPreset
    deliveryScope?: DeliveryScope
    title?: string
    description?: string
  },
  mobile?: boolean
) {
  if (item.workflowPreset !== 'quick_fix') {
    return ''
  }
  if (item.deliveryScope === 'server') {
    return serverChecks
  }
  if (item.deliveryScope === 'custom') {
    return mobile ? '涉及端上改动时，按 mobile-fact-audit --mode work 核对双端实现与 FACT。' : ''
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
