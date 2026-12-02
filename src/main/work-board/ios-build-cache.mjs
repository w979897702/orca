import { createHash } from 'node:crypto'
import { lstat, readdir, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

import { runWorkBoardCommand as run } from './work-board-command.mjs'

// 临时目录不属于 Workspace，只接受登记路径推导出的目录和 Xcode 写入的工程身份。
export async function inspectIosBuildCache(worktreePath, workspacePath) {
  if (process.platform !== 'darwin') {
    return null
  }
  if (!path.isAbsolute(worktreePath) || path.dirname(worktreePath) !== workspacePath) {
    return null
  }
  const hash = createHash('sha1').update(worktreePath).digest('hex').slice(0, 12)
  const target = path.join(await realpath(process.env.TMPDIR || '/tmp'), `paramia-ios-nx-${hash}`)
  const root = await lstat(target).catch((error) => {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (!root) {
    return null
  }
  const cache = { path: target, bytes: null, signature: '', reason: '' }
  try {
    if (!root.isDirectory() || root.uid !== process.getuid()) {
      throw new Error('目录类型或所有者不符')
    }
    // 系统回收构建文件后可能留下目录和框架链接，只读检查，不跟随或删除这些链接。
    const contents = await run('/usr/bin/find', [
      '-P',
      target,
      '!',
      '-type',
      'd',
      '!',
      '-type',
      'l',
      '-print',
      '-quit'
    ])
    if (!contents.stdout) {
      return null
    }
    const configs = await readdir(target, { withFileTypes: true })
    const identity = [root.dev, root.ino, root.mtimeMs]
    for (const config of configs.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!config.isDirectory() || !['Debug', 'Inhouse', 'Release'].includes(config.name)) {
        throw new Error('存在未识别的构建目录或文件')
      }
      const plist = path.join(target, config.name, 'info.plist')
      const stat = await lstat(plist).catch((error) => {
        if (error.code === 'ENOENT') {
          throw new Error(`缺少 ${config.name}/info.plist，无法核实缓存归属`)
        }
        throw error
      })
      if (!stat.isFile()) {
        throw new Error('Xcode 工程记录类型异常')
      }
      const { stdout } = await run('/usr/bin/plutil', [
        '-extract',
        'WorkspacePath',
        'raw',
        '-o',
        '-',
        plist
      ])
      if (stdout.trimEnd() !== path.join(worktreePath, 'ios', 'paramia-ios.xcodeproj')) {
        throw new Error('Xcode 工程路径与登记工作树不一致')
      }
      identity.push(config.name, stat.ino, stat.mtimeMs)
    }
    const { stdout } = await run('/usr/bin/du', ['-sk', target])
    cache.bytes = Number(stdout.split(/\s+/)[0]) * 1024
    if (!Number.isSafeInteger(cache.bytes)) {
      throw new Error('无法读取缓存占用')
    }
    cache.signature = JSON.stringify(identity)
  } catch (error) {
    cache.reason = `iOS 构建缓存暂不能清理：${error.message}`
  }
  return cache
}

export async function verifyIosBuildCache(cache, workspace) {
  const current = await inspectIosBuildCache(cache.worktreePath, workspace.workspacePath)
  if (current?.reason) {
    throw new Error(current.reason)
  }
  if (
    !current ||
    current.path !== cache.path ||
    current.signature !== cache.signature ||
    current.bytes !== cache.bytes
  ) {
    throw new Error('iOS 构建缓存已变化，请重新预检')
  }
}

export async function removeIosBuildCache(cache, workspace, assertCurrent) {
  await verifyIosBuildCache(cache, workspace)
  assertCurrent()
  await rm(cache.path, { recursive: true })
}
