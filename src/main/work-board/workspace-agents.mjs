import { effectiveDeliveryScope, scopeBoundary } from '../../shared/work-items/delivery-scope.ts'
import { defaultRoleRouting, isMobileWorkspace } from '../../shared/work-items/role-routing.ts'
import {
  instructions,
  releaseRepositoryHint,
  deviceHandoff,
  registerDesign,
  customStageAction,
  featureChecklist,
  versionPpeName,
  testPolicy,
  prReview,
  stageCollaboration,
  trackingReviewStatus
} from '../../shared/work-items/workflow-stage-actions.ts'
import { hasMediaPrep } from './workspace-media-prep.mjs'
import {
  workflowStageIds,
  trackingSourceHint,
  quickFixChecks,
  autoPilotInstruction,
  shouldUseMobileWorkflow
} from '../../shared/work-items/workflow-stages.ts'
import { writeAtomically } from './atomic-text-file.mjs'
import { existsSync, lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { repositoryDeliveryPolicy } from './repository-delivery-policy.mjs'

export const AGENTS_START_MARKER = '<!-- codex-control-center:agents:start -->'
export const AGENTS_END_MARKER = '<!-- codex-control-center:agents:end -->'
export const WORK_ITEM_START_MARKER = '<!-- codex-control-center:work-item:start -->'
export const WORK_ITEM_END_MARKER = '<!-- codex-control-center:work-item:end -->'

const LEGACY_FILES = new Map([
  ['WORK-ITEM.md', '<!-- codex-control-center:requirement -->'],
  ['REQUIREMENT.md', '<!-- codex-control-center:requirement -->'],
  ['SOLUTION.md', '<!-- codex-control-center:solution -->'],
  ['STATUS.md', '<!-- codex-control-center:status -->'],
  ['DECISIONS.md', '<!-- codex-control-center:decisions -->']
])

function inline(value) {
  return String(value ?? '')
    .trim()
    .replace(/[\r\n\t]+/g, ' ')
    .replaceAll('`', "'")
}

function relativePath(workspace, target) {
  const relative = path.relative(workspace.workspacePath, target)
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(`仓库 worktree 不在 Workspace 内：${target}`)
  }
  return relative.split(path.sep).join('/')
}

function withWorkspaceBlock(existing, workspace, filePath, deliveryScope, trackingSourcePath) {
  const range = managedRange(existing, filePath)
  const block = render(workspace, deliveryScope, trackingSourcePath)
  return range
    ? existing.slice(0, range.start) + block + existing.slice(range.end)
    : existing?.trim()
      ? `${block}\n\n${existing}`
      : `${block}\n`
}

function readRegularFile(filePath) {
  if (!existsSync(filePath)) {
    return null
  }
  const info = lstatSync(filePath)
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error(`Workspace 文件不是普通文件：${filePath}`)
  }
  return readFileSync(filePath, 'utf8')
}

function inspectRoot(workspacePath) {
  if (!existsSync(workspacePath)) {
    return false
  }
  const info = lstatSync(workspacePath)
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`Workspace 根目录无效：${workspacePath}`)
  }
  return true
}

function markedRange(content, filePath, startMarker, endMarker, label) {
  if (content === null) {
    return null
  }
  const starts = content.split(startMarker).length - 1
  const ends = content.split(endMarker).length - 1
  if (starts === 0 && ends === 0) {
    return null
  }
  const start = content.indexOf(startMarker)
  const end = content.indexOf(endMarker)
  if (starts !== 1 || ends !== 1 || start > end) {
    throw new Error(`AGENTS.md ${label}标记残缺、重复或顺序错误：${filePath}`)
  }
  return { start, end: end + endMarker.length }
}

const managedRange = (content, filePath) =>
  markedRange(content, filePath, AGENTS_START_MARKER, AGENTS_END_MARKER, 'Workspace 受管')
const workItemRange = (content, filePath) =>
  markedRange(content, filePath, WORK_ITEM_START_MARKER, WORK_ITEM_END_MARKER, 'Work Item 受管')

function deviceInstructions(workspace, mobileSelected) {
  return [
    ...(mobileSelected || isMobileWorkspace(workspace)
      ? [
          '## 移动端仓库与设备',
          '',
          '- App UI 优先使用 Android 的 `mobile-android-ui` 或 iOS 的 `mobile-ios-ui`。同时修改双端时先明确共享文案、接口和埋点归属，分端验证后统一验收。',
          `- 绑定设备：Android ${inline(workspace.androidSimulator) || '未选择'}，iOS ${inline(workspace.iosSimulator) || '未选择'}。`,
          '- 派工提供 Work 编号和平台。操作者按 manage-work-items Skill 以自己的身份领取租约，acquired 后只操作返回的 Android serial 或 iOS UDID。复用已开机设备，遇到登录拦截优先尝试用当前设备已有账号登录；仅无可用账号或需人工验证时再请用户在当前设备协助登录，不换机器。',
          '- 代码改动或验收任务在 push 成功后归还；等待确认或复验期间保留租约和设备。用户明确要求提前释放，或纯只读任务已确认结束时可提前归还。保持真机运行，只关闭自己启动的模拟器。',
          `- ${deviceHandoff}`
        ]
      : ['涉及移动端设备时，按 manage-work-items Skill 领取和归还模拟器。']),
    ''
  ]
}
function render(workspace, deliveryScope, trackingSourcePath) {
  const scope = effectiveDeliveryScope(deliveryScope, workspace.repositories)
  const mobile = shouldUseMobileWorkflow(workspace.repositories, scope)
  const hint =
    trackingSourcePath && mobile
      ? trackingSourceHint(inline(trackingSourcePath), workspace.repositories)
      : ''
  const repositories = workspace.repositories.map((repository) => {
    const relative = relativePath(workspace, repository.worktreePath)
    const agentsPath = path.join(repository.worktreePath, 'AGENTS.md')
    const agents = existsSync(agentsPath)
      ? `[${relative}/AGENTS.md](./${relative}/AGENTS.md)`
      : '仓库根无 `AGENTS.md`'
    return `- **${inline(repository.name)}**：目录 \`${relative}\`，基准 \`${inline(repository.baseBranch)}\`，分支 \`${inline(repository.branchName || workspace.branchName)}\`，状态 \`${inline(repository.status)}\`，${agents}。`
  })
  const resources = workspace.resources.map(
    (resource) => `- [${inline(resource.name)}](<${resource.url}>)`
  )
  return [
    AGENTS_START_MARKER,
    `# 工作区 ${inline(workspace.name)}（\`${inline(workspace.id)}\`）`,
    '',
    '- 本文件位于根目录。',
    `- 默认分支：\`${inline(workspace.branchName)}\``,
    '',
    '## 仓库规则',
    '',
    ...(repositories.length ? repositories : ['- 当前没有仓库。']),
    '- 分支起点和 PR 目标须为各仓基准分支。`mobile` 相关仓普通需求和修复禁直合 `main`。',
    '',
    ...(hint ? [`- ${hint}`, ''] : []),
    // 未提供交付范围的旧工作区仍按设备绑定和仓库路径生成设备指引。
    ...(scope === 'server' || (deliveryScope != null && scope === 'custom' && !mobile)
      ? []
      : deviceInstructions(workspace, deliveryScope === 'custom')),
    ...(resources.length ? ['## 资料链接', '', ...resources, ''] : []),
    '## 使用边界',
    '- 构建复用主仓和本机共享缓存。禁将 GRADLE_USER_HOME、PARAMIA_IOS_*_DIR 指向当前工作树，禁设 PARAMIA_IOS_SKIP_TMP_PRUNE=1。',
    '',
    '- 深层 AGENTS.md 优先，按需查 README、事实源。仅缺失、变更或写冲突时补读需求、环境、授权。',
    '- 派工、首次写入前核对路径。源仓和其他 Work 只读，禁切分支、改代码。',
    '- 缺仓先查 `orca work repo list <WORK> --full --json`，再领 `orca work repo add <WORK> --repository-id <ID> --json`。只改本 Work 的 `ready` 仓 `worktreePath`。',
    '- 合并独立查询，依赖串行。长输出落盘，截断则缩小范围。限时等待，勿频繁轮询，保留强制验证。',
    '- 工作区不决定角色、文件范围、版本门禁或 Git 交付状态。',
    '',
    repositoryDeliveryPolicy(),
    AGENTS_END_MARKER
  ].join('\n')
}

const crossReview = {
  auto: '核对 diff 和验证结果。业务增删达到 500 行（不计测试、文档）或涉及数据库变更、鉴权、权限边界、跨端协议、核心状态流转须另派只读预审。',
  required: '无论改动行数，均须另派「代码复核｜任务名」只读预审。',
  off: '豁免独立交叉复核，主控核对改动和验证结果。'
}

const roleTitles = {
  coordinator: '主控协调',
  code: '代码改动 / UI 改动',
  ui_design: '设计评审',
  ui_acceptance: 'UI 验收 / UI 评审',
  tracking_verify: '埋点验收',
  code_review: '代码复核'
}

function cliValue(value) {
  return /^[\w./:+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`
}

function roleTable(routes) {
  return [
    '## manage-work-items 派工',
    '',
    '主控只查单文件或状态（1–2 步），秒级派工 5–15 行即交还对话。长方案、批量审文件或截图、超 10 秒命令（含 commit、push、构建、打包、排查）派后台。',
    '',
    '子会话限派工范围。orchestration `worker-start --worktree current --task-title "前缀｜任务名"` 加表中参数。',
    '',
    '|前缀（角色）|参数|',
    '|---|---|',
    ...Object.entries(roleTitles).map(([role, title]) => {
      const { agent, model, effort } = routes[role]
      const flags = [`--agent ${cliValue(agent)}`]
      if (model || effort) {
        flags.push(`--model ${model ? cliValue(model) : '<当前默认模型>'}`)
      }
      if (effort) {
        flags.push(`--effort ${cliValue(effort)}`)
      }
      return `|${title}（${role}） | \`${flags.join(' ').replaceAll('|', '\\|')}\`|`
    })
  ]
}

const standardWorkflow = [
  '- 主轨：PRD/设计评审、技术方案、开发、功能测试、UI 验收、复核交付。',
  `- 埋点：评审（tracking_review）、开发、验收。${trackingReviewStatus}`,
  '- YAML 定稿且页面或入口就绪即派 code 接线。复核交付前埋点全 done，无埋点全 skipped，否则补齐或经用户明确同意后补。',
  '- 仅拆独立任务，列平台、入口、范围、取舍、规则、接口、验收点。UI 先给依据、页面状态和操作结果，可引定稿，小改一句。',
  '- 默认每仓一分支一 PR，完整构建端到端验收通过才交付。分批合入前请用户确认已交付和剩余范围。',
  '- 按方案审代码。按仓库规范和 ui-acceptance 查布局、文案、交互，附技能路径、设备、构建、截图、差异和未测项。',
  '- 埋点另派，查事件、字段、顺序、漏报和重复，按需用 Orbit 抓包，交证据及复现步骤。'
]

function customWorkflow(item, mobile) {
  if (item.autoPilotUntil) {
    return []
  }
  return [
    'tech_design',
    'implement',
    'feature_test',
    'ui_acceptance',
    'tracking_review',
    'review_deliver'
  ].map((stage) => `- ${stage}：${customStageAction(stage, mobile)}`)
}

function renderWorkItem(item, routes, workspace) {
  const scope = effectiveDeliveryScope(item.deliveryScope, workspace.repositories)
  const mobile = shouldUseMobileWorkflow(workspace.repositories, scope)
  const custom = scope === 'custom'
  const server = scope === 'server'
  const checks = quickFixChecks({ ...item, deliveryScope: scope }, mobile)
  const quickFix = item.workflowPreset === 'quick_fix'
  const review = crossReview[item.crossReviewMode]
  const ppe = versionPpeName(item.groupName)
  const ppeHint = ppe ? [`- 版本共用 PPE \`${ppe}\`，先查集群再复用，勿删环境或他人服务。`] : []
  // 需求中的受管标记仅作正文，避免破坏后续区块定位。
  const requirement = String(item.description || item.title).replace(
    /<!-- codex-control-center:/g,
    '&lt;!-- codex-control-center:'
  )
  if (item.workflowPreset === 'release') {
    return [
      WORK_ITEM_START_MARKER,
      `# ${inline(item.identifier)} · ${inline(item.groupName)} 版本总控（release）`,
      requirement,
      '',
      '本版本共用当前主控和独占工作区，默认空仓。按用户选择独立执行阶段，可任意排序。全部完成或跳过后即可结单。',
      ...ppeHint,
      ...workflowStageIds.release.map(
        (id) => `- ${id} · ${instructions[id][0]}：${instructions[id][1]}`
      ),
      releaseRepositoryHint.replaceAll('<WORK-ID>', item.identifier),
      prReview,
      `按实际结果运行 orca work stage set ${item.identifier} <stage> done，跳过时使用 skipped。`,
      WORK_ITEM_END_MARKER
    ].join('\n')
  }
  return [
    WORK_ITEM_START_MARKER,
    `# ${inline(item.identifier)} ${inline(item.title)}`,
    '',
    `- ${quickFix ? '日常小改（quick_fix）' : '标准需求（standard）'}`,
    ...(!item.autoPilotUntil || custom ? ppeHint : []),
    '',
    ...(!item.autoPilotUntil ? [scopeBoundary[scope], ''] : []),
    ...roleTable(routes),
    '',
    '业务、UI 派 code，模型不可用报阻塞。',
    ...(!item.autoPilotUntil ? [`- ${testPolicy[scope]}`] : []),
    ...(quickFix
      ? [
          '- **日常小改直跑模式**跳过方案拍板和访谈，直接派工实现并验证。扩大范围、影响共享契约或有关键取舍时暂停请用户确认。'
        ]
      : custom
        ? customWorkflow(item, mobile)
        : server
          ? [
              '- 功能测试（feature_test）须在 PPE 验证接口、日志、指标、事件和回滚预案。无端侧改动时仅可跳过 UI 验收与客户端埋点。'
            ]
          : standardWorkflow),
    '- 用户指定仓库优先。',
    ...(!custom && !quickFix && !item.autoPilotUntil
      ? [`- ${registerDesign}`, `- 功能测试：${featureChecklist}`].map((line) =>
          line.replace('<WORK-ID>', item.identifier)
        )
      : []),
    ...(!item.autoPilotUntil && checks ? [checks] : []),
    ...(server || custom ? [] : ['- Web（含 Paramia 官网、分享 H5）优先用 `mobile-web`。']),
    `- 提 PR 前预审（code_review）：${review}`,
    ...(!item.autoPilotUntil ? [`- ${prReview}`] : []),
    '',
    item.autoPilotUntil
      ? autoPilotInstruction(item, hasMediaPrep(workspace), mobile, workspace.repositories)
      : stageCollaboration,
    '',
    '## 当前需求',
    '',
    requirement,
    '',
    WORK_ITEM_END_MARKER
  ].join('\n')
}

export function cleanupLegacyManagedDocuments(workspacePath) {
  if (!inspectRoot(workspacePath)) {
    return []
  }
  const warnings = []
  for (const [name, marker] of LEGACY_FILES) {
    const filePath = path.join(workspacePath, name)
    if (!existsSync(filePath)) {
      continue
    }
    try {
      const content = readRegularFile(filePath)
      if (content.startsWith(`${marker}\n`) || content === marker) {
        unlinkSync(filePath)
      } else {
        warnings.push(`${name} 不含完整旧受管标记，已保留`)
      }
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : `${name} 无法检查`)
    }
  }
  return warnings
}

export function syncWorkspaceAgents(workspace, deliveryScope, trackingSourcePath) {
  if (!inspectRoot(workspace.workspacePath)) {
    return { synced: false, warning: 'Workspace 根目录不存在' }
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  try {
    const existing = readRegularFile(filePath)
    const content = withWorkspaceBlock(
      existing,
      workspace,
      filePath,
      deliveryScope,
      trackingSourcePath
    )
    writeAtomically(filePath, content)
    const warnings = cleanupLegacyManagedDocuments(workspace.workspacePath)
    return { synced: true, warning: warnings.length ? warnings.join('；') : null }
  } catch (error) {
    return { synced: false, warning: error instanceof Error ? error.message : 'AGENTS.md 同步失败' }
  }
}

export function syncWorkspaceWorkItemAgents(
  workspace,
  item,
  routes = defaultRoleRouting,
  trackingSourcePath
) {
  if (!inspectRoot(workspace.workspacePath)) {
    return { synced: false, warning: 'Workspace 根目录不存在' }
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  try {
    const existing = withWorkspaceBlock(
      readRegularFile(filePath),
      workspace,
      filePath,
      item.deliveryScope,
      item.workflowPreset === 'release' ? undefined : trackingSourcePath
    )
    const range = workItemRange(existing, filePath)
    const block = renderWorkItem(item, routes, workspace)
    const content = range
      ? `${existing.slice(0, range.start)}${block}${existing.slice(range.end)}`
      : `${existing}${existing.endsWith('\n') ? '\n' : '\n\n'}${block}\n`
    writeAtomically(filePath, content)
    return { synced: true, warning: null }
  } catch (error) {
    return {
      synced: false,
      warning: error instanceof Error ? error.message : 'Work Item 上下文同步失败'
    }
  }
}

// 后台刷新只替换已有的 Work 区块，保留当前阶段生成的工作区指令。
export function refreshWorkItemBlock(workspace, item, routes = defaultRoleRouting) {
  if (!inspectRoot(workspace.workspacePath)) {
    return
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  const existing = readRegularFile(filePath)
  const range = workItemRange(existing, filePath)
  if (!range) {
    return
  }
  const root = managedRange(existing, filePath)
  if (root && root.start < range.end && range.start < root.end) {
    throw new Error(`AGENTS.md 受管区块重叠：${filePath}`)
  }
  const block = renderWorkItem(item, routes, workspace)
  if (existing.slice(range.start, range.end) !== block) {
    writeAtomically(filePath, existing.slice(0, range.start) + block + existing.slice(range.end))
  }
}

export function removeWorkspaceWorkItemAgents(workspace) {
  if (!inspectRoot(workspace.workspacePath)) {
    return { synced: false, warning: 'Workspace 根目录不存在' }
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  try {
    const existing = readRegularFile(filePath)
    const range = workItemRange(existing, filePath)
    if (!range) {
      return { synced: true, warning: null }
    }
    writeAtomically(
      filePath,
      `${`${existing.slice(0, range.start)}${existing.slice(range.end)}`
        .replace(/\n{3,}/g, '\n\n')
        .trimEnd()}\n`
    )
    return { synced: true, warning: null }
  } catch (error) {
    return {
      synced: false,
      warning: error instanceof Error ? error.message : 'Work Item 上下文清理失败'
    }
  }
}

export function assertWorkspaceRootDeletable(workspace) {
  if (!existsSync(workspace.workspacePath)) {
    return { exists: false }
  }
  inspectRoot(workspace.workspacePath)
  const entries = readdirSync(workspace.workspacePath)
  for (const name of entries) {
    const filePath = path.join(workspace.workspacePath, name)
    if (name !== 'AGENTS.md') {
      throw new Error(`Workspace 根目录仍包含未知内容：${name}`)
    }
    const content = readRegularFile(filePath)
    const workspaceRange = managedRange(content, filePath)
    if (!workspaceRange) {
      throw new Error('AGENTS.md 缺少 Workspace 受管区块，不能永久删除 Workspace')
    }
    const withoutWorkspace = `${content.slice(0, workspaceRange.start)}${content.slice(workspaceRange.end)}`
    const itemRange = workItemRange(withoutWorkspace, filePath)
    const unmanaged = itemRange
      ? `${withoutWorkspace.slice(0, itemRange.start)}${withoutWorkspace.slice(itemRange.end)}`
      : withoutWorkspace
    if (unmanaged.trim()) {
      throw new Error('AGENTS.md 含有用户内容，不能永久删除 Workspace')
    }
  }
  return { exists: true }
}
