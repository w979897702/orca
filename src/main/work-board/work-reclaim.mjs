import { runWorkBoardCommand as run } from './work-board-command.mjs'
import { indexWorkspacePaths, workBoardRunning } from './work-board-running.mjs'
import { isInside } from './git-workspace.mjs'

export function expiredWork(item) {
  return item.status === 'done' && Date.parse(item.completedAt) < Date.now() - 3 * 86400000
}

export async function assertIdle(host, item, workspace) {
  const { worktrees } = await host.getWorktreePs(10000, true, false, undefined, {
    includeSidebarHidden: true
  })
  if (worktrees.length >= 10000) {
    throw new Error('工作区运行状态不完整')
  }
  const rows = worktrees.filter((r) => r.hostId === 'local')
  const directories = [
    workspace.workspacePath,
    ...workspace.repositories.map((r) => r.worktreePath)
  ]
  const index = await indexWorkspacePaths(rows, directories)
  const matching = new Set(directories.flatMap(index))
  for (const row of rows) {
    if (
      isInside(workspace.workspacePath, row.path) ||
      item.orcaSessions?.some((s) => s.worktreeId === row.worktreeId)
    ) {
      matching.add(row)
    }
  }
  const running = await workBoardRunning(rows, new Set(), host)
  const { workspaceRunning, agents, scope } = running(matching, item.orcaSessions, false, true)
  if (
    workspaceRunning ||
    [...agents].some(
      (a) =>
        a.restoredUnconfirmed ||
        a.subagentObservation === 'unverifiable' ||
        ['blocked', 'waiting', 'permission'].includes(a.mainAgent?.state ?? a.state)
    ) ||
    [...scope].some(
      (r) =>
        r.liveTerminalCount ||
        r.hasAttachedPty ||
        r.unverifiableTerminalCount ||
        r.sidebarStatus === 'permission'
    )
  ) {
    throw new Error('会话或终端仍活跃或等待确认')
  }
  if (
    workspaceRunning === null &&
    (matching.size || item.orcaSessions?.length || item.execution?.bindings?.length)
  ) {
    throw new Error('无法确认会话和终端空闲')
  }
}

export async function assertPushed(repository, live) {
  const git = async (...args) =>
    (
      await run('git', ['-C', repository.worktreePath, ...args], {
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
          GIT_OPTIONAL_LOCKS: '0'
        },
        timeout: 10000,
        maxBuffer: 1024 * 1024
      })
    ).stdout.trim()
  const head = await git('rev-parse', 'HEAD')
  const branch = await git('branch', '--show-current')
  if (!branch) {
    throw new Error('detached HEAD')
  }
  const upstream = await git(
    'for-each-ref',
    '--format=%(upstream:remotename)',
    `refs/heads/${branch}`
  )
  const remote = upstream || 'origin'
  const ref = `refs/heads/${branch}`
  if (remote === '.' || remote.startsWith('-')) {
    throw new Error('无远端分支')
  }
  const tip = live
    ? (
        await git(
          '-c',
          'credential.interactive=false',
          'ls-remote',
          '--exit-code',
          '--heads',
          remote,
          ref
        )
      ).split(/\s/)[0]
    : `refs/remotes/${remote}/${ref.slice(11)}`
  await git('merge-base', '--is-ancestor', head, tip)
  if (live) {
    if (
      (await git(
        'status',
        '--porcelain=v1',
        '--untracked-files=all',
        '--ignore-submodules=none'
      )) ||
      head !== (await git('rev-parse', 'HEAD'))
    ) {
      throw new Error('存在未提交或未跟踪文件，或 HEAD 已变化')
    }
  }
}
