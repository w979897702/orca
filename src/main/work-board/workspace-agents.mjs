import { normalizeDeliveryScope, scopeBoundary } from '../../shared/work-items/delivery-scope.ts'
import { defaultRoleRouting, isMobileWorkspace } from '../../shared/work-items/role-routing.ts'
import { trackingReviewCompletion } from '../../shared/work-items/workflow-stage-actions.ts'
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

function deviceInstructions(workspace) {
  return [
    ...(isMobileWorkspace(workspace)
      ? [
          '## 移动端仓库与设备',
          '',
          '- App UI 优先使用 Android 的 `mobile-android-ui` 或 iOS 的 `mobile-ios-ui`。同时修改双端时，各派一个代码实现会话在对应工作树验证。指定一方维护共享文案、接口和埋点，两端交付后统一验收。',
          `- 绑定设备：Android ${inline(workspace.androidSimulator) || '未选择'}，iOS ${inline(workspace.iosSimulator) || '未选择'}。`,
          '- 派工提供 Work 编号和平台。操作者按 manage-work-items Skill 以自己的身份领取租约，acquired 后只操作返回的 Android serial 或 iOS UDID。复用已开机设备，遇到登录拦截请用户在当前设备登录。',
          '- 代码改动或验收任务在 push 成功后归还；等待确认或复验期间保留租约和设备。用户明确要求提前释放，或纯只读任务已确认结束时可提前归还。保持真机运行，只关闭自己启动的模拟器。',
          '- 断连或结果未知时按 manage-work-items Skill 查询 status。主控只有在确认原会话已停止后才可按 Skill 代还（reclaim）。'
        ]
      : ['涉及移动端设备时，按 manage-work-items Skill 领取和归还模拟器。']),
    ''
  ]
}
function render(workspace, deliveryScope, trackingSourcePath) {
  const hint =
    trackingSourcePath &&
    deliveryScope !== 'server' &&
    shouldUseMobileWorkflow(workspace.repositories)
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
    ...(deliveryScope === 'server' ? [] : deviceInstructions(workspace)),
    '## 资料链接',
    '',
    ...(resources.length ? resources : ['- 当前没有资料链接。']),
    '',
    '## 使用边界',
    '',
    '- 修改前完整读取适用 `AGENTS.md`（更深目录优先），按任务定位 README 和事实源相关章节；已读且未变内容复用。',
    '- 首次写入每个仓库前核对当前 Work 的仓库归属、worktree 路径和 `ready` 状态；领取 Work 不代表已添加仓库。任务所需仓库缺失时，主动按 manage-work-items Skill 添加并等待就绪，仅在返回的 worktree 修改；源仓库和其他 Work 的仓库仅供只读调研。',
    '- 复用已提供的需求、环境和授权；仅信息缺失、明确变化或写入冲突时补读。',
    '- 合并独立查询，依赖步骤顺序执行；长输出落盘后只读必要片段，截断后缩小查询。长任务有界等待完成再读取结果与失败部分，避免频繁轮询，保留项目强制验证。',
    '- Workspace 只提供本地上下文，不声明任务角色、文件范围、版本门禁或 Git 交付状态。',
    '',
    repositoryDeliveryPolicy(),
    AGENTS_END_MARKER
  ].join('\n')
}

const crossReview = {
  auto: {
    label: '按需（有效改动 ≥ 500 行或高风险触发）',
    instruction:
      '提 PR 或合入前，主控核对 diff。排除测试与文档后，有效业务代码的新增与删除合计达到 500 行，或涉及数据库变更、鉴权/权限边界、跨端协议契约、核心状态流转中的任一项，须独立复核。其余常规小改动由主控核对 diff 和验证结果后交付。'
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
    '主控通过 orchestration Skill 使用 `worker-start --worktree current --keep-open` 派工。按角色补齐下列参数；`--task-title` 使用「前缀｜任务名」。主控与设计、UI 验收路由相同时可直接执行，独立复核须另开只读会话。',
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
  '- 功能主轨（5 步）按 PRD / 设计评审 → 技术方案 → 功能开发 → UI 验收 → 复核与交付推进。',
  '- 埋点并行子轨（3 步）按埋点评审 → 埋点开发 → 埋点验收推进。定稿 YAML 和对应页面或入口就绪后，tracking_implement 按 code 路由派工，无需等待功能开发完成。无埋点时可将三步全部标为 skipped。',
  `- **埋点评审（\`tracking_review\`）** ${trackingReviewCompletion}`,
  '- 除仅服务端需求外，review_deliver 前检查埋点子轨。三步既未全部 done，也未全部 skipped 时，先补齐埋点，或请用户明确确认本次先交付功能、埋点后续补。',
  '- 主控先对齐目标、范围、关键取舍与验收条件。UI 改动先由设计角色写清页面、状态、操作结果和验收要点；已有定稿直接引用，小改用一句话说明。再派给代码实现角色。',
  '- 混合需求由主控确定业务规则、接口和状态，界面可独立实施时才拆分。派工说明平台、入口、设计依据、工作树、修改范围和验收标准；同一场景多会话并行时由主控负责整体验收。',
  '- 每个仓库默认一个功能分支和 PR，在包含全部改动的构建上端到端验收。分阶段合入先说明已交付和未完成的范围，请用户确认；各部分均通过后才报告完整交付。',
  '- UI 验收角色按同一方案评审代码，用 ui-acceptance Skill 和仓库规范验证实际布局、文案与交互。派工提供 Skill 路径，回传设备、构建、截图、差异与未覆盖项。问题交回实现角色修改，再复验。',
  '- 埋点验收角色核对事件、字段、顺序、漏报和重复上报，按需用 Orbit 抓包。与 UI 验收同时需要时分别派工；仅验收时回传证据和复现步骤。主控汇总，有取舍时请用户拍板，最终验收由用户确认。'
]

function renderWorkItem(item, routes, workspace) {
  const mobile = shouldUseMobileWorkflow(workspace.repositories)
  const scope = normalizeDeliveryScope(item.deliveryScope)
  const server = scope === 'server'
  const checks = quickFixChecks(item, mobile)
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
    '- 按用户要求管理工作项，遵循 manage-work-items Skill。',
    '',
    '## 交付范围与修改边界',
    '',
    scopeBoundary[scope],
    '',
    '## 工作项协作',
    '',
    '以下派工、评审与验收要求由 Orca 指定的工作区主对话执行。子对话按各自的派工范围工作。',
    '',
    ...roleTable(routes),
    '',
    '所有业务和 UI 代码改动都派给代码实现角色，模型不可用时回报阻塞。',
    ...(quickFix
      ? [
          '- 本 Work 为**日常小改直跑模式**。跳过前置方案拍板和逐轮访谈，直接派工实现并验证。范围扩大、影响共享契约或遇到关键取舍时暂停并请用户确认。'
        ]
      : server
        ? ['- 用服务端日志、指标和事件核对 PPE 联调结果，无端侧改动时可跳过 UI 与客户端埋点验收。']
        : standardWorkflow),
    ...(!item.autoPilotUntil && checks ? [checks] : []),
    ...(server
      ? []
      : ['- Web 改动、评审和验收优先使用 `mobile-web` 仓库，包括 Paramia 官网、分享 H5 等。']),
    '- 用户明确指定仓库时按其要求执行。派工前核对当前 Work 中对应仓库的工作树，缺少时按 `manage-work-items` Skill 添加并等待 `ready`，在任务说明里写明实际工作树路径。',
    `- 交叉复核：${review.instruction}`,
    ...(item.crossReviewMode === 'off'
      ? []
      : [
          '- 需要独立复核时，使用「代码复核｜任务名」派独立复核角色对照需求与 diff 检查。发现问题交回实现角色修复，再由原评审复核。'
        ]),
    '',
    ...(item.autoPilotUntil
      ? [autoPilotInstruction(item, hasMediaPrep(workspace), mobile), '']
      : []),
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
