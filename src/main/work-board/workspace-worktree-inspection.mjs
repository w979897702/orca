import path from 'node:path'
import { lstatSync, realpathSync, readFileSync } from 'node:fs'
import { lstat, realpath, readFile } from 'node:fs/promises'

// 管理和写前检查同步执行，首屏用异步文件接口走同一套校验。
function* inspect(repository, { lstat, realpath, readFile }) {
  try {
    const target = yield realpath(repository.worktreePath)
    if ((yield lstat(repository.worktreePath)).isSymbolicLink()) {
      return 'worktree 路径是符号链接'
    }
    const marker = path.join(target, '.git')
    if (!(yield lstat(marker)).isFile()) {
      return 'worktree 的 Git 标记无效'
    }
    const match = /^gitdir: (.+)\s*$/.exec(yield readFile(marker, 'utf8'))
    if (!match) {
      return 'worktree 的 Git 标记无效'
    }
    const gitDir = yield realpath(path.resolve(target, match[1].trim()))
    const backlink = (yield readFile(path.join(gitDir, 'gitdir'), 'utf8')).trim()
    if ((yield realpath(path.resolve(gitDir, backlink))) !== (yield realpath(marker))) {
      return 'worktree 登记与目录不一致'
    }
    const targetCommon = yield realpath(
      path.resolve(gitDir, (yield readFile(path.join(gitDir, 'commondir'), 'utf8')).trim())
    )
    const sourceMarker = path.join(repository.sourcePath, '.git')
    let sourceGit = sourceMarker
    if ((yield lstat(sourceMarker)).isFile()) {
      const sourceMatch = /^gitdir: (.+)\s*$/.exec(yield readFile(sourceMarker, 'utf8'))
      if (!sourceMatch) {
        return '来源仓库的 Git 标记无效'
      }
      sourceGit = path.resolve(repository.sourcePath, sourceMatch[1].trim())
      sourceGit = path.resolve(
        sourceGit,
        (yield readFile(path.join(sourceGit, 'commondir'), 'utf8')).trim()
      )
    }
    if (targetCommon !== (yield realpath(sourceGit))) {
      return 'worktree 与来源仓库不一致'
    }
    return null
  } catch {
    return 'worktree 目录或 Git 登记缺失，请检查残留文件'
  }
}

function* repairable(repository, stat) {
  try {
    const target = yield stat(repository.worktreePath)
    if (!target.isDirectory() || target.isSymbolicLink()) {
      return false
    }
    try {
      yield stat(path.join(repository.worktreePath, '.git'))
      return false
    } catch (error) {
      return error.code === 'ENOENT'
    }
  } catch (error) {
    return error.code === 'ENOENT'
  }
}

function inspectSync(check) {
  let step = check.next()
  while (!step.done) {
    step = check.next(step.value)
  }
  return step.value
}

export function isRepairableWorktree(repository) {
  return inspectSync(repairable(repository, lstatSync))
}

export function worktreeProblem(repository) {
  return inspectSync(
    inspect(repository, {
      lstat: lstatSync,
      realpath: realpathSync,
      readFile: readFileSync
    })
  )
}

async function inspectAsync(check) {
  let step = check.next()
  while (!step.done) {
    try {
      step = check.next(await step.value)
    } catch (error) {
      step = check.throw(error)
    }
  }
  return step.value
}

export async function inspectBoardDirectory(space, { management = false } = {}) {
  const { workspacePath } = space
  let available = false
  if (path.isAbsolute(workspacePath) && path.resolve(workspacePath) === workspacePath) {
    try {
      available = (await lstat(workspacePath)).isDirectory()
    } catch {
      available = false
    }
  }
  const repositories = []
  for (const repo of space.repositories) {
    const problem =
      repo.status === 'ready' || (repo.status === 'failed' && repo.baseCommit)
        ? await inspectAsync(inspect(repo, { lstat, realpath, readFile }))
        : null
    repositories.push(
      problem
        ? {
            ...repo,
            status: 'failed',
            worktreeProblem: problem,
            ...(management && { worktreeRepairable: await inspectAsync(repairable(repo, lstat)) }),
            recordedError: repo.error,
            error: repo.error ? `${repo.error}；${problem}` : problem
          }
        : repo
    )
  }
  const failed = repositories.some((r) => r.worktreeProblem)
  return {
    ...space,
    repositories,
    status: failed && (!management || !space.archivedAt) ? 'error' : space.status,
    ...(!management && { directoryChecked: true }),
    workspaceAvailable: available && !failed
  }
}

export function inspectWorkspaceRecord(space) {
  return inspectBoardDirectory(space, { management: true })
}
