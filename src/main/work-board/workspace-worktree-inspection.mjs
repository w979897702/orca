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

export function isRepairableWorktree(repository) {
  try {
    const target = lstatSync(repository.worktreePath)
    if (!target.isDirectory() || target.isSymbolicLink()) {
      return false
    }
    try {
      lstatSync(path.join(repository.worktreePath, '.git'))
      return false
    } catch (error) {
      return error.code === 'ENOENT'
    }
  } catch (error) {
    return error.code === 'ENOENT'
  }
}

export function worktreeProblem(repository) {
  const check = inspect(repository, {
    lstat: lstatSync,
    realpath: realpathSync,
    readFile: readFileSync
  })
  let step = check.next()
  while (!step.done) {
    step = check.next(step.value)
  }
  return step.value
}

async function boardProblem(repository) {
  const check = inspect(repository, { lstat, realpath, readFile })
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

export async function inspectBoardDirectory(space) {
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
        ? await boardProblem(repo)
        : null
    repositories.push(
      problem
        ? {
            ...repo,
            status: 'failed',
            worktreeProblem: problem,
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
    status: failed ? 'error' : space.status,
    directoryChecked: true,
    workspaceAvailable: available && !failed
  }
}
