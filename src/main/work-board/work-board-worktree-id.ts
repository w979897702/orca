import path from 'node:path'
import { splitWorktreeId } from '../../shared/worktree/id'

// 只迁移根工作区，保留同目录下独立工作区实例的标识。
export function sameWorkspaceRoot(id: string, directory: string): boolean {
  const tree = splitWorktreeId(id)
  return (
    !!tree?.repoId &&
    path.isAbsolute(tree.worktreePath) &&
    path.resolve(tree.worktreePath) === path.resolve(directory)
  )
}
