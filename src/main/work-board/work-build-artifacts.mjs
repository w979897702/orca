import { mapWithConcurrencyUntilFailure } from '../../shared/concurrency/map-with-concurrency.ts'
import path from 'node:path'
import { lstat, readdir, realpath, rename } from 'node:fs/promises'
import { diskBytes, missing, iosCacheSnapshot, verifyIosBuildCache } from './ios-build-cache.mjs'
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

async function* candidates(root, deadline, signal) {
  const dirs = ['']
  while (dirs.length) {
    signal?.throwIfAborted()
    if (Date.now() > deadline) {
      throw new Error('构建产物扫描超时')
    }
    const batch = dirs.splice(-2)
    const folders = await Promise.all(
      batch.map((dir) => readdir(path.join(root, dir), { withFileTypes: true }))
    )
    for (const [index, children] of folders.entries()) {
      const dir = batch[index]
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
}

async function targetInfo(root, relative) {
  const target = path.join(root, relative)
  const info = await lstat(target)
  if (
    (await realpath(target)) !== target ||
    (!info.isDirectory() && !info.isFile()) ||
    info.dev !== (await lstat(root)).dev
  ) {
    throw new Error('构建路径越界')
  }
  return {
    path: target,
    root,
    relative,
    directory: info.isDirectory(),
    dev: info.dev,
    ino: info.ino,
    modified: info.mtimeMs
  }
}

async function assertDisposable(root, targets, signal) {
  const limits = { signal, timeout: 10000, maxBuffer: 1024 * 1024 }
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
      ...targets.map((target) => target.relative)
    ],
    limits
  )
  if (stdout) {
    throw new Error('含受版本控制或未忽略的文件')
  }
  const dirs = targets.filter((target) => target.directory).map((target) => target.path)
  if (dirs.length) {
    const { stdout: marker } = await runWorkBoardCommand(
      '/usr/bin/find',
      ['-P', ...dirs, '(', '-name', '.git', '-o', '-name', '.active.lock', ')', '-print', '-quit'],
      limits
    )
    if (marker) {
      throw new Error('包含嵌套 Git 仓库或构建锁')
    }
  }
}

async function measureTarget({ directory: _directory, ...target }, signal) {
  return { ...target, bytes: await diskBytes(target.path, signal) }
}

async function inspectBatch(root, paths, signal, deadline) {
  const skipped = []
  const targets = []
  for (const relative of paths) {
    signal?.throwIfAborted()
    try {
      targets.push(await targetInfo(root, relative))
    } catch (error) {
      skipped.push({ path: path.join(root, relative), reason: error.message })
    }
  }
  if (!targets.length) {
    return skipped
  }
  // 只有整组都安全时才复用结果。发现保护项或命令失败时逐项判断，执行前始终逐项复核。
  let individually = targets.length === 1
  if (!individually) {
    try {
      await assertDisposable(root, targets, signal)
    } catch {
      signal?.throwIfAborted()
      individually = true
    }
  }
  const results = []
  for (const target of targets) {
    signal?.throwIfAborted()
    if (Date.now() > deadline) {
      throw new Error('扫描超时，保留剩余文件')
    }
    try {
      if (individually) {
        await assertDisposable(root, [target], signal)
      }
      results.push(await measureTarget(target, signal))
    } catch (error) {
      signal?.throwIfAborted()
      skipped.push({ path: target.path, reason: error.message })
    }
  }
  return [...results, ...skipped]
}

export async function scanBuildArtifacts(
  workspaces,
  workspace,
  entry,
  deadline,
  signal,
  inspections
) {
  const skipped = entry.skippedArtifacts
  for (const repository of workspace.repositories) {
    signal?.throwIfAborted()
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
        allowDirty: true,
        signal
      }
      const inspection = workspaces.git.inspectCleanup(check)
      inspections.set(repository.repositoryId, inspection)
      if ((await inspection).missing) {
        continue
      }
      const targets = []
      for await (const relative of candidates(root, deadline, signal)) {
        if (entry.artifacts.length + skipped.length + targets.length >= 500) {
          skipped.push({ path: root, reason: '条目过多，保留剩余文件' })
          break
        }
        targets.push(relative)
      }
      const batches = []
      for (let i = 0; i < targets.length; i += 12) {
        batches.push(targets.slice(i, i + 12))
      }
      const results = await mapWithConcurrencyUntilFailure(batches, 2, (paths) =>
        inspectBatch(root, paths, signal, deadline)
      )
      for (const result of results.flat()) {
        if (result.reason) {
          skipped.push(result)
        } else {
          entry.artifacts.push(result)
        }
      }
    } catch (error) {
      signal?.throwIfAborted()
      skipped.push({ path: root, reason: error.message })
    }
  }
}

export async function pruneArtifacts(workspaces, workspace, entry, assertCurrent, pending) {
  const inspections = new Map()
  const snapshot = iosCacheSnapshot()
  const removed = []
  const skipped = [...entry.skippedArtifacts]
  let releasedBytes = 0
  for (const target of [...entry.artifacts, ...entry.iosCaches.filter((c) => !c.reason)]) {
    try {
      if (target.worktreePath) {
        const remove = await verifyIosBuildCache(target, workspace, snapshot)
        await remove(assertCurrent, pending)
      } else {
        const repository = workspace.repositories.find((r) => r.worktreePath === target.root)
        if (!inspections.has(target.root)) {
          inspections.set(
            target.root,
            workspaces.git.inspectCleanup({
              repository,
              worktreePath: target.root,
              workspacePath: workspace.workspacePath,
              branchName: workspace.branchName,
              verifyOwnership: true,
              allowDirty: true
            })
          )
        }
        const inspection = await inspections.get(target.root)
        const info = await targetInfo(target.root, target.relative)
        await assertDisposable(target.root, [info])
        const checked = await measureTarget(info)
        if (
          inspection.missing ||
          checked.dev !== target.dev ||
          checked.ino !== target.ino ||
          checked.modified !== target.modified ||
          checked.bytes !== target.bytes
        ) {
          throw new Error('构建产物已变化，请重新预览')
        }
        await pending.stage(target, path.dirname(workspace.workspacePath), async (dest) => {
          const current = await lstat(target.path)
          if (
            current.dev !== target.dev ||
            current.ino !== target.ino ||
            current.mtimeMs !== target.modified ||
            (await realpath(target.path)) !== target.path
          ) {
            throw new Error('构建产物已变化，请重新预览')
          }
          assertCurrent()
          await rename(target.path, dest)
        })
      }
      releasedBytes += target.bytes
      removed.push({ path: target.path, bytes: target.bytes })
    } catch (error) {
      skipped.push({ path: target.path, reason: error.message })
    }
  }
  return { releasedBytes, removed, skipped }
}
