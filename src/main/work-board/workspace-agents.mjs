import { effectiveDeliveryScope, scopeBoundary } from '../../shared/work-items/delivery-scope.ts'
import { defaultRoleRouting, isMobileWorkspace } from '../../shared/work-items/role-routing.ts'
import {
  registerDesign,
  stageAction,
  featureChecklist,
  stageCollaboration,
  trackingReviewCompletion
} from '../../shared/work-items/workflow-stage-actions.ts'
import { hasMediaPrep } from './workspace-media-prep.mjs'
import {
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
          '- 断连或结果未知时按 manage-work-items Skill 查询 status。主控只有在确认原会话已停止后才可按 Skill 代还（reclaim）。'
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
      : '未找到仓库根 `AGENTS.md`'
    return `- **${inline(repository.name)}**：目录 \`${relative}\`，基准分支 \`${inline(repository.baseBranch)}\`，工作分支 \`${inline(repository.branchName || workspace.branchName)}\`，状态 \`${inline(repository.status)}\`，规则 ${agents}。`
  })
  const resources = workspace.resources.map(
    (resource) => `- [${inline(resource.name)}](<${resource.url}>)`
  )
  return [
    AGENTS_START_MARKER,
    '# Codex Task Center Workspace',
    '',
    '## Workspace',
    '',
    `- 名称：${inline(workspace.name)}`,
    `- ID：\`${inline(workspace.id)}\``,
    `- 路径：\`${inline(workspace.workspacePath)}\``,
    `- 默认工作分支：\`${inline(workspace.branchName)}\``,
    '',
    '## 仓库与规则索引',
    '',
    ...(repositories.length ? repositories : ['- 当前没有仓库。']),
    '',
    ...(hint ? [`- ${hint}`, ''] : []),
    // 未提供交付范围的旧工作区仍按设备绑定和仓库路径生成设备指引。
    ...(scope === 'server' || (deliveryScope != null && scope === 'custom' && !mobile)
      ? []
      : deviceInstructions(workspace, deliveryScope === 'custom')),
    '## 资料链接',
    '',
    ...(resources.length ? resources : ['- 当前没有资料链接。']),
    '',
    '## 使用边界',
    '',
    '- 修改前读完适用的 AGENTS.md，深层优先。按需查 README 和事实源，复用未变内容。',
    '- 派工及首次写入前核实仓库和路径。仅改当前 Work 的 ready 工作树，源仓和其他 Work 只读。缺仓按 manage-work-items 添加并等待就绪。',
    '- 需求、环境和授权仅在缺失、变化或写入冲突时补读。',
    '- 合并独立查询，依赖步骤串行。长输出落盘，只读必要片段，截断时缩小范围。长任务有界等待，避免频繁轮询，保留强制验证。',
    '- Workspace 仅提供上下文，不定义角色、文件范围、版本门禁或 Git 交付状态。',
    '',
    repositoryDeliveryPolicy(),
    AGENTS_END_MARKER
  ].join('\n')
}

const crossReview = {
  auto: {
    label: '按需',
    instruction:
      '提 PR 或合入前主控查 diff 和验证结果。业务代码增删达到 500 行（不计测试和文档），或涉及数据库变更、鉴权和权限边界、跨端协议、核心状态流转，须独立复核。'
  },
  required: {
    label: '必做（提 PR/合入前须独立复核）',
    instruction: '提 PR 或合入前，无论改动行数，主控都须完成独立复核。'
  },
  off: {
    label: '关闭（本次豁免）',
    instruction: '本次 Work 豁免独立交叉复核，由主控核对改动与验证结果后直接交付。'
  }
}

const roleLabels = {
  coordinator: ['主控协调', '主控协调'],
  code: ['代码实现', '代码改动 / UI 改动'],
  ui_design: ['UI 方案与设计评审', '设计评审'],
  ui_acceptance: ['UI 验收与评审', 'UI 验收 / UI 评审'],
  tracking_verify: ['埋点核对与验收', '埋点验收'],
  code_review: ['独立交叉复核', '代码复核']
}

function cliValue(value) {
  return /^[\w./:+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`
}

function roleTable(routes) {
  return [
    '## 角色派工速查',
    '',
    '子会话仅在派工范围内工作。主控用 orchestration 的 `worker-start --worktree current --keep-open` 和下表参数派工，`--task-title` 为「前缀｜任务名」。同路由可自做设计和 UI 验收，独立复核另开只读会话。',
    '',
    '| 角色 | 派工参数 | 标题前缀 |',
    '| --- | --- | --- |',
    ...Object.entries(roleLabels).map(([role, [label, title]]) => {
      const { agent, model, effort } = routes[role]
      const flags = [`--agent ${cliValue(agent)}`]
      if (model || effort) {
        flags.push(`--model ${model ? cliValue(model) : '<当前默认模型>'}`)
      }
      if (effort) {
        flags.push(`--effort ${cliValue(effort)}`)
      }
      return `| ${label}（${role}） | \`${flags.join(' ').replaceAll('|', '\\|')}\` | ${title} |`
    })
  ]
}

const standardWorkflow = [
  '- 功能主轨从 PRD / 设计评审、技术方案、功能开发、功能测试、UI 验收到复核与交付。',
  `- 埋点子轨含评审（tracking_review）、开发、验收。${trackingReviewCompletion}`,
  '- 定稿 YAML 和页面或入口就绪即可派 code 接线。review_deliver 前埋点须全部 done，无埋点全部 skipped，否则先补齐或请用户明确同意后补。',
  '- 主控明确目标、范围、取舍、规则、接口、状态和验收条件。UI 设计先说明页面、状态、操作结果和验收点，可引用定稿或一句话说明小改。只拆可独立实施的任务，注明平台、入口、设计依据和验收标准。',
  '- 每仓默认一个功能分支和 PR。主控用完整构建做端到端验收，通过后交付。分批合入前列明已交付和剩余范围，请用户确认。',
  '- UI 验收按方案审代码，按仓库规范和 ui-acceptance 查布局、文案与交互。派工给 Skill 路径，回传设备、构建、截图、差异和未测项。',
  '- 埋点单独派工核对事件、字段、顺序、漏报和重复，按需用 Orbit 抓包，回传证据和复现步骤。主控汇总，用户确认验收。'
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
  ].map((stage) => `- ${stage}：${stageAction('custom', stage, false, mobile)}`)
}

function renderWorkItem(item, routes, workspace) {
  const scope = effectiveDeliveryScope(item.deliveryScope, workspace.repositories)
  const mobile = shouldUseMobileWorkflow(workspace.repositories, scope)
  const custom = scope === 'custom'
  const server = scope === 'server'
  const checks = quickFixChecks({ ...item, deliveryScope: scope }, mobile)
  const quickFix = item.workflowPreset === 'quick_fix'
  const review = crossReview[item.crossReviewMode]
  // 需求中的受管标记仅作正文，避免破坏后续区块定位。
  const requirement = String(item.description || item.title).replace(
    /<!-- codex-control-center:/g,
    '&lt;!-- codex-control-center:'
  )
  return [
    WORK_ITEM_START_MARKER,
    '# 当前 Work Item',
    '',
    `- 编号：${inline(item.identifier)}`,
    `- 标题：${inline(item.title)}`,
    `- 场景预设：${quickFix ? '日常小改（quick_fix）' : '标准需求（standard）'}`,
    `- 交叉复核：${review.label}`,
    '- 按用户要求和 manage-work-items 管理工作项。',
    '',
    '## 交付范围与修改边界',
    '',
    scopeBoundary[scope],
    '',
    ...roleTable(routes),
    '',
    '业务与 UI 代码均派 code，模型不可用时报阻塞。',
    ...(quickFix
      ? [
          '- 本 Work 为**日常小改直跑模式**。跳过前置方案拍板和逐轮访谈，直接派工实现并验证。范围扩大、影响共享契约或遇到关键取舍时暂停并请用户确认。'
        ]
      : custom
        ? customWorkflow(item, mobile)
        : server
          ? [
              '- 功能测试（feature_test）须在 PPE 验证接口、日志、指标、事件和回滚预案。无端侧改动时仅可跳过 UI 验收与客户端埋点。'
            ]
          : standardWorkflow),
    ...(!custom && !quickFix && !item.autoPilotUntil
      ? [`- ${registerDesign}`, `- 功能测试：${featureChecklist}`].map((line) =>
          line.replace('<WORK-ID>', item.identifier)
        )
      : []),
    ...(!item.autoPilotUntil && checks ? [checks] : []),
    ...(server || custom ? [] : ['- Web（含 Paramia 官网、分享 H5）优先用 `mobile-web`。']),
    '- 用户指定仓库优先。',
    `- 交叉复核：${review.instruction}`,
    ...(item.crossReviewMode === 'off'
      ? []
      : ['- 独立复核派「代码复核｜任务名」只读对照需求和 diff。']),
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
      trackingSourcePath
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
