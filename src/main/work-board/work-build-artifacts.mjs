import path from 'node:path'
import { lstat, readdir, realpath, rm } from 'node:fs/promises'
import { diskBytes, missing, removeIosBuildCache } from './ios-build-cache.mjs'
import { runWorkBoardCommand } from './work-board-command.mjs'

function outputDirectory(relative) {
  return (
    /^\.tmp\/(?:ios-|work[^/]*-ios|tracking-verify-)[^/]*$/.test(relative) ||
    /^\.ai_workflow\/tmp\/gradle[^/]*$/.test(relative) ||
    /^(?:\.tmp\/|\.ai_workflow\/tmp\/)?build-cache-[^/]+$/.test(relative) ||
    /^android\/ButterflyLink\/(?:(?!src\/)[^/]+\/)*build$/.test(relative) ||
    /(?:^|\/)(?:\.next|\.nuxt|\.vite|dist\/\.cache)$/.test(relative)
  )
}

async function* candidates(root, deadline) {
  const dirs = ['']
  while (dirs.length) {
    if (Date.now() > deadline) {
      throw new Error('构建产物扫描超时')
    }
    const dir = dirs.pop()
    const children = await readdir(path.join(root, dir), { withFileTypes: true })
    if (dir && children.some((c) => c.name === '.git')) {
      continue
    }
    for (const child of children) {
      const relative = dir ? `${dir}/${child.name}` : child.name
      if (child.isDirectory()) {
        if (outputDirectory(relative)) {
          yield relative
        } else if (child.name === 'node_modules') {
          const vite = path.join(root, relative, '.vite')
          if ((await lstat(vite).catch(missing))?.isDirectory()) {
            yield `${relative}/.vite`
          }
        } else if (!['.git', '.gradle', 'Pods'].includes(child.name)) {
          dirs.push(relative)
        }
      } else if (child.isFile() && /(?:\.mp4|^\.tmp\/.*)\.sb-[^/]+$/.test(relative)) {
        yield relative
      }
    }
  }
}

async function inspectTarget(root, relative) {
  const target = path.join(root, relative)
  const info = await lstat(target)
  if (
    (await realpath(target)) !== target ||
    (!info.isDirectory() && !info.isFile()) ||
    info.dev !== (await lstat(root)).dev
  ) {
    throw new Error('构建路径越界')
  }
  const limits = { timeout: 10000, maxBuffer: 1024 * 1024 }
  const { stdout } = await runWorkBoardCommand(
    'git',
    [
      '-C',
      root,
      '--literal-pathspecs',
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      relative
    ],
    limits
  )
  if (stdout) {
    throw new Error('含受版本控制或未忽略的文件')
  }
  if (info.isDirectory()) {
    const { stdout: marker } = await runWorkBoardCommand(
      '/usr/bin/find',
      ['-P', target, '(', '-name', '.git', '-o', '-name', '.active.lock', ')', '-print', '-quit'],
      limits
    )
    if (marker) {
      throw new Error('包含嵌套 Git 仓库或构建锁')
    }
  }
  const bytes = await diskBytes(target)
  return { path: target, bytes, signature: [info.dev, info.ino, info.mtimeMs, bytes].join(':') }
}

export async function scanBuildArtifacts(workspaces, workspace, entry, deadline) {
  const skipped = entry.skippedArtifacts
  for (const repository of workspace.repositories) {
    if (repository.status === 'cleaned') {
      continue
    }
    const root = repository.worktreePath
    try {
      if (
        process.platform === 'win32' ||
        path.dirname(root) !== workspace.workspacePath ||
        (await realpath(root)) !== root
      ) {
        throw new Error('仅支持本机受管工作树')
      }
      const check = {
        repository,
        worktreePath: root,
        workspacePath: workspace.workspacePath,
        branchName: workspace.branchName,
        verifyOwnership: true,
        allowDirty: true
      }
      await workspaces.git.inspectCleanup(check)
      for await (const relative of candidates(root, deadline)) {
        if (Date.now() > deadline || entry.artifacts.length + skipped.length >= 500) {
          throw new Error('扫描超时或条目过多，保留剩余文件')
        }
        try {
          const candidate = await inspectTarget(root, relative)
          entry.artifacts.push({ ...candidate, relative, root })
        } catch (error) {
          skipped.push({ path: path.join(root, relative), reason: error.message })
        }
      }
    } catch (error) {
      skipped.push({ path: root, reason: error.message })
    }
  }
}

export async function pruneArtifacts(workspaces, workspace, entry, assertCurrent) {
  const removed = []
  const skipped = [...entry.skippedArtifacts]
  let releasedBytes = 0
  for (const target of [...entry.artifacts, ...entry.iosCaches.filter((c) => !c.reason)]) {
    try {
      if (target.worktreePath) {
        await removeIosBuildCache(target, workspace, assertCurrent)
      } else {
        const repository = workspace.repositories.find((r) => r.worktreePath === target.root)
        const inspection = await workspaces.git.inspectCleanup({
          repository,
          worktreePath: target.root,
          workspacePath: workspace.workspacePath,
          branchName: workspace.branchName,
          verifyOwnership: true,
          allowDirty: true
        })
        if (
          inspection.missing ||
          (await inspectTarget(target.root, target.relative)).signature !== target.signature
        ) {
          throw new Error('构建产物已变化，请重新预览')
        }
        assertCurrent()
        await rm(target.path, { recursive: true })
      }
      releasedBytes += target.bytes
      removed.push({ path: target.path, bytes: target.bytes })
    } catch (error) {
      skipped.push({ path: target.path, reason: error.message })
    }
  }
  return { releasedBytes, removed, skipped }
}
