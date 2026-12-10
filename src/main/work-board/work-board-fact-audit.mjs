import {
  normalizeVersionKey,
  releaseVersionLabel
} from '../../shared/work-items/release-calendar.ts'
import { quotePosixShellUnlessPlain } from '../../shared/shell/launch/shell-argument-quoting.ts'
import { normalizeGitRemoteUrl } from '../../shared/git/remotes/git-remote-identity.ts'
import { parseGitHubPrUrl } from '../../shared/work-items/pr-status.ts'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { isPostReleaseDataReviewWork } from '../../shared/work-items/data-review.ts'

const auditSuffix = ' 版本 Fact 核对'
export const regressionSuffix = ' 版本提审前回归'

function prepareVersionScope({ workItems, store }, version, actor, suffix) {
  const key = normalizeVersionKey(version)
  const label = releaseVersionLabel(version)
  if (!key || !label) {
    throw new Error('请输入版本号，例如 215 或 2.1.5')
  }
  const mobile = store.listRepositories().find((repo) => repo.name.toLowerCase() === 'mobile')
  if (!mobile || !isWorkspaceDirectory(mobile.sourcePath)) {
    throw new Error('未在仓库配置中找到本地 mobile 仓库，请先在仓库页登记')
  }
  const related = workItems
    .getSnapshot()
    .items.filter(
      (item) => item.status !== 'canceled' && normalizeVersionKey(item.groupName ?? '') === key
    )
  let audit = related.find((item) => {
    if (item.title !== item.groupName + suffix || item.workflowPreset !== 'quick_fix') {
      return false
    }
    if (!item.workspaceId) {
      return true
    }
    const workspace = store.getWorkspace(item.workspaceId)
    return (
      item.workspaceBinding === 'exclusive' &&
      workspace?.branchName &&
      !workspace.repositories.length
    )
  })
  if (!audit) {
    audit = workItems.createItem(
      {
        title: label + suffix,
        groupName: label,
        workflowPreset: 'quick_fix',
        status: 'in_progress'
      },
      actor
    )
  } else if (audit.status !== 'in_progress') {
    audit = workItems.updateItem(
      audit.id,
      { status: 'in_progress', ifVersion: audit.version },
      actor
    )
  }

  const mobileRemote = normalizeGitRemoteUrl(mobile.remoteUrl ?? '')
    ?.toLowerCase()
    .replace(/^ssh\.github\.com\//, 'github.com/')
  const branches = new Set()
  const prs = new Set()
  const works = related.filter(
    (item) =>
      item.id !== audit.id &&
      (suffix !== regressionSuffix ||
        (!isPostReleaseDataReviewWork(item) && item.title !== item.groupName + regressionSuffix))
  )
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
      if (suffix === regressionSuffix) {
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
  return { workId: audit.id, command, label, works }
}

export function preparePreReviewRegression(services, version, actor) {
  const { workId, label, command, works } = prepareVersionScope(
    services,
    version,
    actor,
    regressionSuffix
  )
  return {
    workId,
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

export function prepareFactAudit(services, version, actor) {
  const { workId, command, label } = prepareVersionScope(services, version, actor, auditSuffix)
  return {
    workId,
    instruction: [
      `按 mobile-fact-audit Skill 对 ${label} 执行 release 模式版本级 FACT 核对，检查对应 release/* 和 feature/* 分支。`,
      command,
      '以预检结果为范围，按专题并行核对 Android↔iOS、Android→FACT、iOS→FACT、FACT→代码，并检查 docs/releases/ 版本记录。',
      '在当前体检 Work 输出分层体检表，分别列出文档缺口、双端实现差异和已一致项。本次只读核对，等待用户确认后再派工修复。'
    ].join('\n\n')
  }
}
