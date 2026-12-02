import { lstatSync } from 'node:fs'
import path from 'node:path'
function inspectWorkspace(workspacePath) {
  if (
    typeof workspacePath !== 'string' ||
    !path.isAbsolute(workspacePath) ||
    path.resolve(workspacePath) !== workspacePath ||
    workspacePath.includes('\0')
  ) {
    return { available: false, reason: 'workspace 路径不是标准绝对路径' }
  }
  try {
    const information = lstatSync(workspacePath)
    if (information.isSymbolicLink()) {
      return { available: false, reason: 'workspace 根目录不能是符号链接' }
    }
    if (!information.isDirectory()) {
      return { available: false, reason: 'workspace 路径不是目录' }
    }
    return { available: true, reason: null }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { available: false, reason: 'workspace 不存在或已清理' }
    }
    return { available: false, reason: '无法读取 workspace 目录' }
  }
}
export function isWorkspaceDirectory(directory) {
  return inspectWorkspace(directory).available
}
