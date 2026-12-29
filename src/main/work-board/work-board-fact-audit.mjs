import {
  normalizeVersionKey,
  releaseVersionLabel
} from '../../shared/work-items/release-calendar.ts'
import { quotePosixShellUnlessPlain } from '../../shared/shell/launch/shell-argument-quoting.ts'
import { normalizeGitRemoteUrl } from '../../shared/git/remotes/git-remote-identity.ts'
import { parseGitHubPrUrl } from '../../shared/work-items/pr-status.ts'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { legacyReleaseAction } from '../../shared/work-items/release-readiness.ts'

export function releaseScope(workItems, version, target, stage) {
  const key = normalizeVersionKey(version)
  const label = releaseVersionLabel(version)
  if (!key || !label) {
    throw new Error('请输入版本号，例如 215 或 2.1.5')
  }
  // 单独建总控只需按版本查重，启动阶段时才需要汇总完整需求。
  const related = workItems
    .getSnapshot({ summary: !stage })
    .items.filter(
      (item) => item.status !== 'canceled' && normalizeVersionKey(item.groupName ?? '') === key
    )
  const release = related.find((item) => item.workflowPreset === 'release')
  if (
    target &&
    (release?.id !== target.id ||
      release.status === 'done' ||
      (release.workflowStages[stage]?.updatedAt ?? null) !== target.ifStageUpdatedAt)
  ) {
    throw new Error('版本总控或阶段状态已变化，请刷新后重试')
  }
  const works = related.filter(
    (item) => item.workflowPreset !== 'release' && !legacyReleaseAction(item.title)
  )
  return { key, label, works, release }
}

function prepareVersionScope(store, { label, works }, regression) {
  const mobile = store.listRepositories().find((repo) => repo.name.toLowerCase() === 'mobile')
  if (!mobile || !isWorkspaceDirectory(mobile.sourcePath)) {
    return '未登记可用的本地 mobile 源仓。按 Skill 先确认只读版本来源，无法核实的范围标为受阻，不要代报通过。'
  }
  const mobileRemote = normalizeGitRemoteUrl(mobile.remoteUrl ?? '')
    ?.toLowerCase()
    .replace(/^ssh\.github\.com\//, 'github.com/')
  const branches = new Set()
  const prs = new Set()
  for (const work of works) {
    const workspace = work.workspaceId && store.getWorkspace(work.workspaceId)
    for (const repo of workspace?.repositories ?? []) {
      const branch = repo.branchName || workspace.branchName
      if (
        repo.repositoryId === mobile.id &&
        branch &&
        !/^(?:main$|release\/|feature\/)/.test(branch)
      ) {
        branches.add(branch)
      }
    }
    for (const pr of work.deliverySummary?.prUrls ?? []) {
      if (regression) {
        const target = parseGitHubPrUrl(pr)
        if (!target || mobileRemote !== `github.com/${target.owner}/${target.repo}`.toLowerCase()) {
          continue
        }
      }
      prs.add(pr)
    }
  }
  const args = ['--repo', mobile.sourcePath, '--mode', 'release', '--version', label, '--fetch']
  for (const branch of branches) {
    args.push('--work-branch', branch)
  }
  for (const pr of prs) {
    args.push('--work-pr', pr)
  }
  const command = `python3 ~/.agents/skills/mobile-fact-audit/scripts/collect_fact_scope.py ${args
    .map(quotePosixShellUnlessPlain)
    .join(' ')}`
  return command
}

export function preparePreReviewRegression(store, scope) {
  const { label, works } = scope
  const command = prepareVersionScope(store, scope, true)
  return {
    instruction: [
      `先读取并遵循 release-pre-review-regression Skill，为 ${label} 做提审前回归。运行以下命令汇聚本版本改动，核对 release/feature 分支及尚未合入的 Work 分支与 PR。`,
      command,
      '预检脚本会按作者筛选。补查不限制作者的版本分支 diff 和 PR 列表，逐一核实候选 Work 分支和 PR 的合入状态，标明仍未合入的项目及无法核实的范围。',
      '按业务模块说明改动、涉及的共用组件以及可能受影响的老功能。输出按 P0/P1/P2 风险分级的 Android/iOS 实机手动回归 Checklist，逐项写明端别、前置条件、操作路径、预期结果及关联 Work/PR。',
      '由 AI 在 Android 和 iOS 上实际执行可自动化的回归流程，逐项记录实际结果，并截图或录屏留证。需人工介入的条目单独列出原因和操作步骤。',
      '双端均只能使用 Release 包，严禁使用 Debug 包替代。运行前核实 Android 和 iOS 包的版本与构建类型。Android 优先通过 orca work simulator acquire 领取在线黑鲨真机。缺少 Release 包或设备时，记录受阻端及未执行项。',
      '本版本 Work 与交付摘要：',
      JSON.stringify(
        works.map((item) => ({
          编号: item.identifier,
          标题: item.title,
          描述摘要: item.description?.slice(0, 480),
          交付摘要: item.deliverySummary
        })),
        null,
        2
      )
    ].join('\n\n')
  }
}

export function prepareFactAudit(store, scope) {
  const { label } = scope
  const command = prepareVersionScope(store, scope, false)
  return {
    instruction: [
      `按 mobile-fact-audit Skill 对 ${label} 执行 release 模式版本级 FACT 核对，检查对应 release/* 和 feature/* 分支。`,
      command,
      '以预检结果为范围，按专题并行核对 Android↔iOS、Android→FACT、iOS→FACT、FACT→代码，并检查 docs/releases/ 版本记录。',
      '在当前版本总控 Work 输出分层体检表，分别列出文档缺口、双端实现差异和已一致项。本次只读核对，等待用户确认后再派工修复。'
    ].join('\n\n')
  }
}
