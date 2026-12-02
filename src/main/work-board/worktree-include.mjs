import { constants } from 'node:fs'
import { chmod, link, lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

import { runWorkBoardCommand as git } from './work-board-command.mjs'

async function statIfPresent(file) {
  try {
    return await lstat(file)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function ignored(root, relative) {
  try {
    await git('git', ['-C', root, 'check-ignore', '-q', '--', `./${relative}`])
    return true
  } catch (error) {
    if (error.code === 1) {
      return false
    }
    throw error
  }
}

async function copyMissing(sourceRoot, targetRoot, relative) {
  const source = path.join(sourceRoot, relative)
  const target = path.join(targetRoot, relative)
  if (!(await statIfPresent(source))?.isFile() || (await realpath(source)) !== source) {
    return
  }

  // 逐级检查目标父目录，已有文件或链接占用该路径时保留原状。
  let directory = targetRoot
  const missing = []
  for (const part of relative.split('/').slice(0, -1)) {
    directory = path.join(directory, part)
    const entry = await statIfPresent(directory)
    if (entry && (!entry.isDirectory() || (await statIfPresent(path.join(directory, '.git'))))) {
      return
    }
    if (!entry) {
      missing.push(directory)
    }
  }

  if (
    (await statIfPresent(target)) ||
    !(await ignored(sourceRoot, relative)) ||
    !(await ignored(targetRoot, relative))
  ) {
    return
  }
  for (const dir of missing) {
    try {
      await mkdir(dir, { mode: 0o700 })
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error
      }
      if (!(await lstat(dir)).isDirectory()) {
        return
      }
    }
  }
  if ((await realpath(directory)) !== directory) {
    return
  }
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await input.stat()
    if (!info.isFile()) {
      return
    }
    // 在同目录写完才发布；并发创建的目标也不会被替换。
    const staging = await mkdtemp(path.join(directory, '.worktree-include-'))
    try {
      // 进程意外退出时，临时副本仍受 Git 忽略，避免把半成品或本机密钥加入提交。
      await writeFile(path.join(staging, '.gitignore'), '*\n', { mode: 0o600 })
      const temporary = path.join(staging, 'file')
      const output = await open(temporary, 'wx', 0o600)
      try {
        await pipeline(input.createReadStream(), output.createWriteStream())
      } finally {
        await output.close()
      }
      await chmod(temporary, info.mode & 0o777)
      try {
        await link(temporary, target)
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error
        }
      }
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  } finally {
    await input.close()
  }
}

export async function copyWorktreeIncludes(sourcePath, worktreePath) {
  const target = await realpath(worktreePath)
  const manifest = path.join(target, '.worktreeinclude')
  if (!(await statIfPresent(manifest))?.isFile()) {
    return
  }
  const source = await realpath(sourcePath)
  const { stdout } = await git(
    'git',
    ['-C', source, 'ls-files', '--others', '--ignored', '-z', `--exclude-from=${manifest}`],
    { maxBuffer: 64 * 1024 * 1024 }
  )
  for (const relative of stdout.split('\0')) {
    if (
      !relative ||
      relative.endsWith('/') ||
      relative
        .split('/')
        .some((part) => !part || part === '..' || part === '.' || part.toLowerCase() === '.git')
    ) {
      continue
    }
    await copyMissing(source, target, relative)
  }
}
