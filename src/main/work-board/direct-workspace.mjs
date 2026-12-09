import { realpathSync } from 'node:fs'
import path from 'node:path'
import { isWorkspaceDirectory } from './workspace-directory.mjs'

export function isDirectWorkspace(workspace) {
  return Boolean(workspace && workspace.branchName === '')
}

export function assertManagedDirectory(workspace) {
  if (isDirectWorkspace(workspace)) {
    throw new Error('原目录直连工作区不执行目录清理，直接删除或归档 Work 不会影响原目录')
  }
}

export function directPath(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw new Error('请输入本机目录的绝对路径')
  }
  const resolved = realpathSync.native(path.resolve(directory))
  if (!isWorkspaceDirectory(resolved)) {
    throw new Error('请选择本机已存在的目录')
  }
  return resolved
}
