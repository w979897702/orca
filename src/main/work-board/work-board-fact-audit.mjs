import {
  normalizeVersionKey,
  releaseVersionLabel
} from '../../shared/work-items/release-calendar.ts'
import { quotePosixShellUnlessPlain } from '../../shared/shell/launch/shell-argument-quoting.ts'
import { isWorkspaceDirectory } from './workspace-directory.mjs'

const suffix = ' 版本 Fact 核对'

export function prepareFactAudit({ workItems, store }, version, actor) {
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

  const branches = new Set()
  const prs = new Set()
  for (const work of related) {
    if (work.id === audit.id) {
      continue
    }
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
  return {
    workId: audit.id,
    instruction: [
      `按 mobile-fact-audit Skill 对 ${label} 执行 release 模式版本级 FACT 核对，检查对应 release/* 和 feature/* 分支。`,
      command,
      '以预检结果为范围，按专题并行核对 Android↔iOS、Android→FACT、iOS→FACT、FACT→代码，并检查 docs/releases/ 版本记录。',
      '在当前体检 Work 输出分层体检表，分别列出文档缺口、双端实现差异和已一致项。本次只读核对，等待用户确认后再派工修复。'
    ].join('\n\n')
  }
}
