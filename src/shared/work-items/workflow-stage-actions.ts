import type { DeliveryScope } from './delivery-scope'

export const stageCollaboration = [
  '- 派工写明工作树路径、可改目录、共享文件和契约归属、所需验证证据及是否允许提交或推进阶段。',
  '- 独立只读调研和排查默认可并行。同一工作树不按平台默认并行写入。只有契约已定、目录严格互斥且指定唯一一人负责共享文件、暂存和提交时才可并行写入。',
  '- worker_done succeeded 只表示任务已执行。主控须阅读本阶段要求的复核和验收结论，确认通过才放行。验收和复验证据注明 commit、工作树状态或实际构建版本。代码或需求变化后按最新版复验受影响部分，不得复用过期构建证据。',
  '- 独立交叉复核未通过、UI 或埋点验收发现差异或检查失败时，须有本阶段写入授权、明确依据（PRD、Figma、埋点 YAML、契约或既有检查）且不扩大范围，才可带复现条件、期望值、证据和版本交原实现者修复，由原评审或验收方复验。仅验收时只报告。',
  '- 每阶段最多返工 2 轮（每轮含修改和复验），任务记录写明轮次、版本、复验结论和未解决项。两轮仍未通过或同一问题复发且无新证据时，暂停等用户决定。',
  '- 遇到方案歧义、关键方案取舍、范围变化、需协助登录时，以及数据库变更、git merge 或 PR 合入前，必须暂停等用户决定。'
].join('\n')

export const trackingReviewCompletion =
  '提 PR 后保持 in_progress，禁止自动完成。DA review、PR 合入且用户明确确认（含手动完成）后才能标为 done。'

export const instructions = {
  prd_design_review: [
    'PRD / 设计评审',
    '使用 review-prd 核对 PRD、设计稿、已有实现和验收条件。需要产品决定的取舍用 grilling 逐项确认。'
  ],
  tracking_review: [
    '埋点评审',
    `使用 client-tracking-spec-review 核对埋点需求与现有事件契约，列出触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。\n${trackingReviewCompletion}`
  ],
  tech_design: [
    '技术方案',
    '使用 technical-design 编写方案，核对接口、影响范围和验证路径。遇到关键取舍用 grilling 确认。'
  ],
  implement: [
    '功能开发',
    '按工作区 AGENTS.md 的 code 路由派工，提供已确认的实现范围和验收要点，由实现会话修改代码并完成项目检查。'
  ],
  ui_acceptance: [
    'UI 验收',
    '按工作区 AGENTS.md 的 ui_acceptance 路由使用 ui-acceptance，对照 PRD 和设计稿验证实际界面的布局、文案与交互，记录截图和结论。'
  ],
  tracking_implement: [
    '埋点开发',
    '按工作区 AGENTS.md 的 code 路由派工，依据定稿事件契约接入埋点，不新增单测。'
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
export const serverChecks = '核对服务端日志、指标和事件，在 PPE 联调验证，检查 DB、配置与回滚方案。'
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
    tracking_implement: '一并核对服务端埋点与服务端下发串联字段，验收前切回真实 PPE 联调。',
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

export function stageAction(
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
    if (
      stage === 'tracking_review' ||
      stage === 'tracking_implement' ||
      stage === 'tracking_verify' ||
      stage === 'ui_acceptance'
    ) {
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
        '无独立 DA 提需、仅有 PRD 内埋点或纯客户端事件时，用 client-tracking-spec-review 核对事件契约，包括触发时机、字段、顺序、去重规则和待确认项。可用 orbit-tracking 核实已有上报。',
        trackingReviewCompletion
      ].join('\n')
    }
    if (stage === 'tracking_implement') {
      return [
        '开工派工前必须实查本地 tracking 仓最新 main，按业务、模块和页面关键词跨版本检索 YAML，禁止只搜当前版本号目录或凭历史记录、旧印象跳过。',
        '查到对应定稿 YAML（ready 或已合入的 spec）时，按工作区 AGENTS.md 的 code 路由派发 Android（android-tracking-dsl-v2）和 iOS（ios-tracking-dsl-v2）双端埋点接线，不新增单测。对应页面或入口代码已存在即可安排接线，无需等待功能开发标为 done。同一工作树内须满足并行写入条件。',
        '只有实查确认无对应定稿 YAML 或用户明确豁免，才允许在未接埋点时将 tracking_implement 标为 done。无法核查时不得视为无定稿。'
      ].join('\n')
    }
    if (stage === 'tracking_verify') {
      return '按工作区 AGENTS.md 的 tracking_verify 路由派工，用 orbit-tracking 抓包，iOS 抓包结果经 adapt_ios_capture.py 适配。对照 tracking 仓定稿 YAML，在 Firebase 和 Self-Hosted ODS 两个通道分别跑通 cli.py verify，核对实际事件、参数、顺序与重复上报情况。'
    }
  }
  if (mobileWorkflow && stage === 'implement') {
    return `${instructions.implement[1]}专注业务功能、UI 与接口联调，不新增单测。`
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
