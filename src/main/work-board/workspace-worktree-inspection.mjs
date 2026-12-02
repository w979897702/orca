import path from 'node:path'
import { lstatSync, realpathSync, readFileSync } from 'node:fs'
export function worktreeProblem(repository) {
  try {
    const target = realpathSync(repository.worktreePath)
    if (lstatSync(repository.worktreePath).isSymbolicLink()) {
      return 'worktree 路径是符号链接'
    }
    const marker = path.join(target, '.git')
    if (!lstatSync(marker).isFile()) {
      return 'worktree 的 Git 标记无效'
    }
    const match = /^gitdir: (.+)\s*$/.exec(readFileSync(marker, 'utf8'))
    if (!match) {
      return 'worktree 的 Git 标记无效'
    }
    const gitDir = realpathSync(path.resolve(target, match[1].trim()))
    const backlink = readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim()
    if (realpathSync(path.resolve(gitDir, backlink)) !== realpathSync(marker)) {
      return 'worktree 登记与目录不一致'
    }
    const targetCommon = realpathSync(
      path.resolve(gitDir, readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim())
    )
    const sourceMarker = path.join(repository.sourcePath, '.git')
    let sourceGit = sourceMarker
    if (lstatSync(sourceMarker).isFile()) {
      const sourceMatch = /^gitdir: (.+)\s*$/.exec(readFileSync(sourceMarker, 'utf8'))
      if (!sourceMatch) {
        return '来源仓库的 Git 标记无效'
      }
      sourceGit = path.resolve(repository.sourcePath, sourceMatch[1].trim())
      sourceGit = path.resolve(
        sourceGit,
        readFileSync(path.join(sourceGit, 'commondir'), 'utf8').trim()
      )
    }
    if (targetCommon !== realpathSync(sourceGit)) {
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
