import { autoPilotInstruction } from '../../shared/work-items/workflow-stages.ts'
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

function render(workspace) {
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
    '## 模拟器',
    '',
    `- Android：${workspace.androidSimulator ? `\`${inline(workspace.androidSimulator)}\`` : '未选择'}`,
    `- iOS：${workspace.iosSimulator ? `\`${inline(workspace.iosSimulator)}\`` : '未选择'}`,
    '- 使用当前会话的 Orca CLI（按 `manage-work-items` Skill 解析，下文以 `orca` 表示）。派工时说明 Work 编号和平台，实际操作会话以自己的身份执行 `orca work simulator acquire <Work编号> --platform <平台> --json`。平台填 android 或 ios。返回 waiting 时稍后重试，返回 acquired 后操作指定设备。遇登录拦截、登录态失效或鉴权失败时暂停，请用户在当前设备完成登录。',
    '- Android 可绑定黑鲨，未绑定时按登记顺序优先领取在线且空闲的黑鲨。真机用返回的 selector 作为 adb serial，AVD 按名称核对 serial，每条 adb 命令都指定该设备。iOS 指定返回的 UDID。复用已开机的设备。',
    '- 有代码改动或验收的任务，必须在本次代码 push 成功后才能归还租约并关闭自己启动的模拟器。阶段验收、交付截图或录屏后等待用户确认，以及复验期间，都要保留租约并保持设备运行。用户明确要求提前释放时，或无代码改动的纯只读调研任务已确认结束时，可以直接归还。',
    '- 归还时保持真机运行，只关闭自己启动的模拟器。实际操作者用 `orca work simulator release <Work编号> --platform <平台> --lease-id <本轮租约> --json` 归还。断连或结果未知时先用 `orca work simulator status <Work编号> --platform <平台> --json` 核对。',
    '- 当前 Work 绑定的主控核实原会话已停止后，可自行代还遗留租约。先用 status 核对原持有人、平台、设备和 leaseId，再以主控身份执行 `orca work simulator reclaim <Work编号> --platform <平台> --owner <原会话> --selector <设备> --lease-id <本轮租约> --owner-stopped --json`。仅断连或暂时无响应时继续保留租约。',
    '',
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

const standardWorkflow = [
  '- 标准需求先对齐目标、范围、关键取舍与验收条件。需用户决定的事项逐项确认，已有定稿时按已确认方案派工。',
  '- UI 改动先由 Gemini 给出方案和验收要点。Gemini 主控可以直接出方案，Codex 主控先用「设计评审｜任务名」委派 Gemini 出方案。方案写清哪些页面和状态会变、用户操作后会看到什么。已有定稿时直接引用并标明本次范围，小改动用一句话写清改哪里、怎样算通过即可。主控拿到方案和验收要点后，一起交给 Codex 实现。',
  '- 同一 Work 同时修改 Android 和 iOS 时，主控为两个平台各开一个独立的 Codex 执行会话。两个会话在各自平台的工作树中实现和验证。主控指定一方维护共享文案 key、接口或埋点定义，并把约定同步给另一方。两端分别回传结果后，主控统一验收。',
  '- 混合需求由主控确定业务规则、接口和状态，仅在界面工作可以独立实施时拆分派工。按钮回调里改变支付、取消或重试行为属于业务逻辑，调整选中描边、间距或字号属于界面改动。',
  '- 同平台同场景即使分多个会话或工作树并行，主控仍对完整用户体验负责。派工时写明界面使用哪些业务状态、各状态如何呈现和响应操作，以及各入口的验收条件。',
  '- 默认将逻辑和 UI 整合到一个功能分支、一个 PR，在包含全部改动的同一构建上完成端到端验收。用户要求合并整个功能时，主控先核实逻辑、UI 和整体验收结果均已齐全。',
  '- 确需分阶段合入时，先说明本次合入后用户能看到什么、还缺什么，取得用户对本次合入范围的明确确认后再合入。子会话完成或局部 PR 合并只更新对应部分的进度。整体验收通过后才报告完整交付。',
  '- Codex 完成 UI 改动后，Gemini 对照同一方案和验收要点评审代码改动和实际运行的界面。发现问题交回 Codex 修改，再由 Gemini 复核修正后的代码和界面，通过后交付。',
  '- Gemini 主控可直接执行 UI 验收、UI 评审和设计评审。主控为 Codex 或需要独立 Gemini 会话时，使用 `worker-start --agent antigravity --worktree current --keep-open`，省略模型和推理档位参数，沿用 Orca 的默认设置。按目标设置 `--task-title`，独立核对界面用「UI 验收｜任务名」，评审 UI 改动用「UI 评审｜任务名」，独立设计或交互评审用「设计评审｜任务名」。模型不可用时回报阻塞。',
  '- 派发 UI 改动、评审或验收时，写明平台、页面入口、设计依据、已登记的仓库工作树、可修改范围和验收标准。独立设计时提供需求、必要背景和已有的设计依据。',
  '- UI 验收由 Gemini 沿用 `ui-acceptance` Skill 和仓库验收规范，检查布局、文案和用户可见的交互。派发验收时提供可读取的 Skill 路径。Gemini 回传设备、构建、截图、差异和未覆盖项。',
  '- 埋点验收由 Codex 核对事件、字段和顺序，检查漏报和重复上报，需要时由 Codex 操作设备并用 Orbit 抓包。同时需要 UI 和埋点验收时，分别安排 Gemini 和 Codex。仅要求验收时只提交证据，发现问题时附复现步骤。',
  '- 主控核对改动和证据后汇总，确有用户取舍时通过原生提问等待决定，最终验收由用户确认。'
]

function renderWorkItem(item) {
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
    '## 工作项协作',
    '',
    '以下派工、评审与验收要求由 Orca 指定的工作区主对话执行。子对话按各自的派工范围工作。',
    '',
    '- 主控通过 orchestration Skill 在当前 Work 派工。所有代码改动都派给 Codex，包括业务逻辑和纯 UI 改动。派给 Codex 时使用 `worker-start --agent codex --worktree current --keep-open`，按目标设置 `--task-title`。业务逻辑等代码改动用「代码改动｜任务名」，界面改动用「UI 改动｜任务名」，埋点验收用「埋点验收｜任务名」。',
    ...(quickFix
      ? [
          '- 本 Work 为**日常小改直跑模式**。边界清晰的小改动跳过前置方案拍板与逐轮访谈，主控直接派 Codex 在当前工作树实现并完成必要验证。若范围扩大、影响共享契约或遇到关键取舍，暂停实施并与用户确认。'
        ]
      : standardWorkflow),
    '- App 的 UI 改动、评审和验收优先使用对应平台的仓库，Android 使用 `mobile-android-ui`，iOS 使用 `mobile-ios-ui`，双端任务分别使用对应仓库。',
    '- Web 改动、评审和验收优先使用 `mobile-web` 仓库，包括 Paramia 官网、分享 H5 等。',
    '- 用户明确指定仓库时按其要求执行。派工前核对当前 Work 中对应仓库的工作树，缺少时按 `manage-work-items` Skill 添加并等待 `ready`，在任务说明里写明实际工作树路径。',
    '- 派发上机工作时提供 Work 编号和平台，执行会话按本文件「模拟器」一节自行领取和归还。',
    `- 交叉复核：${review.instruction}`,
    ...(item.crossReviewMode === 'off'
      ? []
      : [
          '- 需要独立复核时，主控用 `worker-start --agent antigravity --worktree current --keep-open --task-title "代码复核｜任务名"` 新开只读 Gemini 会话，对照需求与 diff 检查。发现问题交回 Codex 修复，再由 Gemini 复核，通过后交付。'
        ]),
    '',
    ...(item.autoPilotUntil ? [autoPilotInstruction(item), ''] : []),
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

export function syncWorkspaceAgents(workspace) {
  if (!inspectRoot(workspace.workspacePath)) {
    return { synced: false, warning: 'Workspace 根目录不存在' }
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  try {
    const existing = readRegularFile(filePath)
    const range = managedRange(existing, filePath)
    const block = render(workspace)
    const content =
      existing === null || !existing.trim()
        ? `${block}\n`
        : range
          ? `${existing.slice(0, range.start)}${block}${existing.slice(range.end)}`
          : `${block}\n\n${existing}`
    writeAtomically(filePath, content)
    const warnings = cleanupLegacyManagedDocuments(workspace.workspacePath)
    return { synced: true, warning: warnings.length ? warnings.join('；') : null }
  } catch (error) {
    return { synced: false, warning: error instanceof Error ? error.message : 'AGENTS.md 同步失败' }
  }
}

export function syncWorkspaceWorkItemAgents(workspace, item) {
  if (!inspectRoot(workspace.workspacePath)) {
    return { synced: false, warning: 'Workspace 根目录不存在' }
  }
  const filePath = path.join(workspace.workspacePath, 'AGENTS.md')
  try {
    const existing = readRegularFile(filePath)
    const range = workItemRange(existing, filePath)
    const block = renderWorkItem(item)
    const content =
      existing === null || !existing.trim()
        ? `${block}\n`
        : range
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
