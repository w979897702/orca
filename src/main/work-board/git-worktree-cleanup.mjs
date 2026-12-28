import { mapSettledWithConcurrency } from '../../shared/concurrency/map-with-concurrency.ts'
import { lstat, open, readdir, realpath, rm, readFile } from 'node:fs/promises'
import { diskBytes, missing } from './ios-build-cache.mjs'
import { constants } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// 与 find -P 相同，只检查真实目录，不跟随符号链接。
async function findGitMarkers(directory, firstOnly = false, ignoreRoot = false, signal) {
  const found = []
  const pending = [directory]
  while (pending.length) {
    signal?.throwIfAborted()
    const current = pending.pop()
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const filename = path.join(current, entry.name)
      if (entry.name === '.git') {
        if (ignoreRoot && current === directory) {
          continue
        }
        found.push(filename)
        if (firstOnly) {
          return found
        }
      } else if (entry.isDirectory()) {
        pending.push(filename)
      }
    }
  }
  return found
}
import { isInside, errorMessage } from './git-workspace.mjs'

export async function inspectCleanup(
  store,
  {
    repository,
    branchName,
    worktreePath,
    workspacePath,
    allowDirty = false,
    signal,
    verifyOwnership = false
  }
) {
  const git = (args) => store.git(args, { signal })
  const workspace = path.resolve(workspacePath)
  const target = path.resolve(worktreePath)
  if (!isInside(workspace, target)) {
    throw new Error(`worktree 不在 Workspace 内：${target}`)
  }
  if (!(await lstat(target).catch(missing))) {
    return { sourcePath: repository.sourcePath, worktreePath: target, missing: true }
  }
  let current = workspace
  for (const segment of ['', ...path.relative(workspace, target).split(path.sep)]) {
    if (segment) {
      current = path.join(current, segment)
    }
    if ((await lstat(current)).isSymbolicLink()) {
      throw new Error(`清理路径包含符号链接：${current}`)
    }
  }
  const actualTarget = await realpath(target)
  try {
    await lstat(path.join(target, '.git'))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error
    }
    throw new Error(
      `${repository.name} 的 Git 标记已缺失，但目录仍有残留；请先核验并备份需要保留的文件，处理残留目录后重新清理`
    )
  }
  const actualRoot = await realpath(await git(['-C', target, 'rev-parse', '--show-toplevel']))
  if (actualTarget !== actualRoot) {
    throw new Error(`worktree 根目录不匹配：${target}`)
  }
  const changes = await git(['-C', target, 'status', '--porcelain=v1', '--untracked-files=all'])
  if (changes && !allowDirty) {
    throw new Error(`${repository.name} 存在未提交修改，不能清理`)
  }
  const currentBranch = await git(['-C', target, 'branch', '--show-current'])
  if (!currentBranch) {
    throw new Error(`${repository.name} 当前处于 detached HEAD，请先将提交保留到分支再清理`)
  }
  // 分支可在工作期间切换或重命名；记录不一致时以来源归属和注册路径核验身份。
  let sourceCommon
  if (verifyOwnership || currentBranch !== branchName) {
    sourceCommon = await realpath(
      await git([
        '-C',
        repository.sourcePath,
        'rev-parse',
        '--path-format=absolute',
        '--git-common-dir'
      ])
    )
    const targetCommon = await realpath(
      await git(['-C', target, 'rev-parse', '--path-format=absolute', '--git-common-dir'])
    )
    const gitDir = await realpath(await git(['-C', target, 'rev-parse', '--absolute-git-dir']))
    if (sourceCommon !== targetCommon || gitDir === targetCommon) {
      throw new Error(`${repository.name} 不是来源仓库的受管 worktree`)
    }
    const registered = await git([
      '-C',
      repository.sourcePath,
      'worktree',
      'list',
      '--porcelain',
      '-z'
    ])
    if (!registered.split('\0').includes(`worktree ${actualTarget}`)) {
      throw new Error(`${repository.name} 的 worktree 未在来源仓库注册`)
    }
  }
  return {
    sourcePath: repository.sourcePath,
    commonDir: sourceCommon,
    worktreePath: target,
    missing: false,
    dirty: Boolean(changes)
  }
}

export async function inspectResidual(store, repository, workspacePath, signal) {
  const git = (args) => store.git(args, { signal })
  if (!repository.baseCommit || repository.status === 'cleaned') {
    return null
  }
  const target = repository.worktreePath
  if (
    !path.isAbsolute(target) ||
    path.dirname(target) !== workspacePath ||
    path.resolve(target) !== target
  ) {
    return null
  }
  const info = await lstat(target).catch((error) => {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (
    !info?.isDirectory() ||
    info.uid !== process.getuid() ||
    (await realpath(target)) !== target
  ) {
    return null
  }
  const marker = await lstat(path.join(target, '.git')).catch((error) => {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  })
  if (marker && (!marker.isFile() || marker.size > 4096 || marker.nlink !== 1)) {
    return null
  }
  if (marker) {
    const pointer = /^gitdir: (.+)\s*$/.exec(await readFile(path.join(target, '.git'), 'utf8'))
    if (!pointer) {
      return null
    }
    const gitdir = path.resolve(target, pointer[1].trim())
    const common = await realpath(
      await git([
        '-C',
        repository.sourcePath,
        'rev-parse',
        '--path-format=absolute',
        '--git-common-dir'
      ])
    )
    if (path.dirname(gitdir) !== path.join(common, 'worktrees')) {
      return null
    }
    const admin = await lstat(gitdir).catch(missing)
    if (admin && (!admin.isDirectory() || (await realpath(gitdir)) !== gitdir)) {
      return null
    }
  }
  const source = await realpath(repository.sourcePath)
  if (source === target || isInside(target, source)) {
    throw new Error('残留路径与来源仓库重叠')
  }
  const registered = await git(['-C', source, 'worktree', 'list', '--porcelain', '-z'])
  for (const field of registered.split('\0')) {
    if (!field.startsWith('worktree ')) {
      continue
    }
    const recorded = field.slice(9)
    const directory = (await realpath(recorded).catch(missing)) ?? recorded
    if (directory === target) {
      return null
    }
    if (isInside(target, directory)) {
      throw new Error('残留目录仍包含已登记的工作树')
    }
  }
  if ((await findGitMarkers(target, true, Boolean(marker), signal)).length) {
    throw new Error('残留目录内含 Git 仓库，请先核对')
  }
  return {
    worktreePath: target,
    bytes: await diskBytes(target, signal),
    identity: [info.dev, info.ino, info.mtimeMs, marker?.ino, marker?.mtimeMs].join(':')
  }
}

export async function removeResidual(store, repository, workspacePath, expected, assertCurrent) {
  const verify = async () => {
    const current = await inspectResidual(store, repository, workspacePath)
    if (
      !current ||
      current.worktreePath !== expected.worktreePath ||
      current.identity !== expected.identity ||
      current.bytes !== expected.bytes
    ) {
      throw new Error('残留目录已变化，请重新预检')
    }
  }
  await verify()
  await prepareReadonlyCache(store, expected.worktreePath, true)
  await assertCurrent()
  await verify()
  await rm(expected.worktreePath, { recursive: true })
}

export async function removeWorktree(
  store,
  { sourcePath, commonDir, worktreePath, missing = false },
  { force = false, beforeRemove, pruneSources } = {}
) {
  if (!missing) {
    await prepareReadonlyCache(store, worktreePath)
    await beforeRemove?.()
    await store.git([
      '-C',
      sourcePath,
      'worktree',
      'remove',
      ...(force ? ['--force'] : []),
      worktreePath
    ])
  }
  if (pruneSources) {
    pruneSources.add(commonDir ?? sourcePath)
  } else if (!beforeRemove) {
    await store.git(['-C', sourcePath, 'worktree', 'prune'])
  }
}

export async function pruneWorktreeSources(store, sources) {
  const directories = [...sources]
  const results = await mapSettledWithConcurrency(directories, 2, (source) =>
    store.git(['-C', source, 'worktree', 'prune'])
  )
  return results.flatMap((result, index) =>
    result.status === 'rejected'
      ? [`清理 Git 工作树登记失败：${directories[index]}：${errorMessage(result.reason)}`]
      : []
  )
}

async function prepareReadonlyCache(store, worktreePath, residual = false) {
  const cacheRelative = '.cache/go-mod'
  let current = worktreePath
  for (const segment of ['', ...cacheRelative.split('/')]) {
    if (segment) {
      current = path.join(current, segment)
    }
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error.code === 'ENOENT') {
        return
      }
      throw error
    }
    if (!info.isDirectory() || info.isSymbolicLink()) {
      return
    }
  }
  if (!residual) {
    if (await store.git(['-C', worktreePath, 'ls-files', '--', cacheRelative])) {
      return
    }
    try {
      await store.git(['-C', worktreePath, 'check-ignore', '-q', '--', `${cacheRelative}/`])
    } catch (error) {
      if (error.cause?.code === 1) {
        return
      }
      throw error
    }
  }
  const visit = async (directory) => {
    // Go 缓存目录默认只读；删除子项需要目录写权限，无需修改缓存文件。
    const handle = await open(
      directory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
    )
    try {
      const info = await handle.stat()
      if (info.uid === process.getuid() && !(info.mode & 0o200)) {
        await handle.chmod((info.mode & 0o7777) | 0o200)
      }
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          await visit(path.join(directory, entry.name))
        }
      }
    } finally {
      await handle.close()
    }
  }
  try {
    await visit(current)
  } catch (error) {
    throw new Error(`准备清理 Go 缓存失败：${current}：${error.message}`, { cause: error })
  }
}

export async function inspectWorkspaceDirectory(
  store,
  { workspacePath, workspaceRoot, repositories = [] }
) {
  if (
    typeof workspacePath !== 'string' ||
    !path.isAbsolute(workspacePath) ||
    path.resolve(workspacePath) !== workspacePath ||
    workspacePath.includes('\0')
  ) {
    throw new Error('Workspace 清理路径不是标准绝对路径')
  }
  const workspace = path.resolve(workspacePath)
  const root = typeof workspaceRoot === 'string' ? path.resolve(workspaceRoot) : ''
  if (workspace === path.parse(workspace).root || workspace === path.resolve(os.homedir())) {
    throw new Error('拒绝清理文件系统根目录或用户主目录')
  }
  if (
    !root ||
    !path.isAbsolute(workspaceRoot) ||
    root !== workspaceRoot ||
    root === path.parse(root).root ||
    root === path.resolve(os.homedir())
  ) {
    throw new Error('Workspace 根目录必须是主目录之外的具体绝对路径')
  }
  const realRoot = (await realpath(root).catch(missing)) ?? root
  const home = await realpath(os.homedir())
  if (
    realRoot === path.parse(realRoot).root ||
    realRoot === home ||
    workspace === home ||
    path.dirname(workspace) !== realRoot
  ) {
    throw new Error('Workspace 清理路径不是当前 Workspace 根目录的直接子目录')
  }
  for (const repository of repositories) {
    const sourcePath =
      typeof repository.sourcePath === 'string' ? path.resolve(repository.sourcePath) : ''
    if (sourcePath && (sourcePath === workspace || isInside(workspace, sourcePath))) {
      throw new Error(`${repository.name} 的仓库源位于目标 Workspace 内`)
    }
    if (
      typeof repository.worktreePath !== 'string' ||
      !path.isAbsolute(repository.worktreePath) ||
      path.resolve(repository.worktreePath) !== repository.worktreePath ||
      !isInside(workspace, repository.worktreePath)
    ) {
      throw new Error(`${repository.name} 的受管 worktree 不在目标 Workspace 内`)
    }
  }

  let existed = true
  try {
    const information = await lstat(workspace)
    if (information.isSymbolicLink()) {
      throw new Error('Workspace 根目录不能是符号链接')
    }
    if (!information.isDirectory()) {
      throw new Error('Workspace 清理路径不是目录')
    }
    if ((await realpath(workspace)) !== workspace) {
      throw new Error('Workspace 路径包含符号链接或非规范路径')
    }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      existed = false
    } else {
      throw error
    }
  }
  return existed
}

export async function inspectRootContents(store, workspace, workspaceRoot, signal) {
  const git = (args) => store.git(args, { signal })
  const root = workspace.workspacePath
  if (
    !(await inspectWorkspaceDirectory(store, {
      workspacePath: root,
      workspaceRoot,
      repositories: workspace.repositories
    }))
  ) {
    throw new Error('Workspace 目录不存在')
  }
  const info = await lstat(root)
  const agents = await lstat(path.join(root, 'AGENTS.md'))
  if (!agents.isFile()) {
    throw new Error('AGENTS.md 不是普通文件')
  }
  const managed = new Set(
    workspace.repositories
      .filter((repo) => repo.status !== 'cleaned')
      .map((repo) => repo.worktreePath)
  )
  const entries = []
  for (const name of (await readdir(root)).sort()) {
    const target = path.join(root, name)
    if (name === 'AGENTS.md' || managed.has(target)) {
      continue
    }
    if (name === '.git') {
      throw new Error('Workspace 根目录本身是 Git 仓库')
    }
    const stat = await lstat(target)
    const worktrees = []
    if (stat.isDirectory()) {
      for (const marker of (await findGitMarkers(target, false, false, signal)).sort()) {
        const worktreePath = path.dirname(marker)
        const sourcePath = await realpath(
          await git(['-C', worktreePath, 'rev-parse', '--path-format=absolute', '--git-common-dir'])
        )
        if (sourcePath === root || isInside(root, sourcePath)) {
          throw new Error(`仓库源位于清理范围内：${worktreePath}`)
        }
        const repository = { name: path.relative(root, worktreePath), sourcePath }
        const inspection = await inspectCleanup(store, {
          repository,
          workspacePath: root,
          worktreePath,
          allowDirty: true,
          signal,
          verifyOwnership: true
        })
        worktrees.push(inspection)
      }
    }
    entries.push({ name, signature: [stat.dev, stat.ino, stat.mtimeMs], worktrees })
  }
  return { identity: [info.dev, info.ino, agents.dev, agents.ino], entries }
}

export async function removeRootEntries(store, workspace, expected, assertCurrent, pruneSources) {
  const root = workspace.workspacePath
  await verifyRootIdentity(root, expected)
  const names = (await readdir(root)).filter((name) => name !== 'AGENTS.md').sort()
  if (JSON.stringify(names) !== JSON.stringify(expected.entries.map((entry) => entry.name))) {
    throw new Error('Workspace 根目录清单已变化，请重新预检')
  }
  for (const entry of expected.entries) {
    const target = path.join(root, entry.name)
    assertCurrent()
    if ((await realpath(root)) !== root) {
      throw new Error('Workspace 路径已变化')
    }
    const stat = await lstat(target)
    if (
      stat.dev !== entry.signature[0] ||
      stat.ino !== entry.signature[1] ||
      stat.mtimeMs !== entry.signature[2]
    ) {
      throw new Error(`清理目标已变化：${target}`)
    }
    for (const tree of entry.worktrees.sort(
      (a, b) => b.worktreePath.length - a.worktreePath.length
    )) {
      await removeWorktree(store, tree, {
        force: tree.dirty,
        beforeRemove: assertCurrent,
        pruneSources
      })
    }
    if (!entry.worktrees.some((tree) => tree.worktreePath === target)) {
      assertCurrent()
      const current = await lstat(target)
      if ((await realpath(root)) !== root || current.dev !== stat.dev || current.ino !== stat.ino) {
        throw new Error(`清理目标已变化：${target}`)
      }
      // 预检后根目录内可能又被检出新仓库，绝不能把新仓库当作普通文件夹递归删除。
      if (stat.isDirectory() && (await findGitMarkers(target, true)).length) {
        throw new Error(`清理目标内仍有 Git 仓库：${target}`)
      }
      assertCurrent()
      await rm(target, { recursive: stat.isDirectory() })
    }
  }
}

export async function removeWorkspaceDirectory(
  store,
  { workspacePath, workspaceRoot, repositories = [] }
) {
  const workspace = workspacePath
  let existed = await inspectWorkspaceDirectory(store, {
    workspacePath,
    workspaceRoot,
    repositories
  })
  if (existed) {
    try {
      await rm(workspace, { recursive: true, force: false, maxRetries: 2, retryDelay: 100 })
    } catch (error) {
      if (error?.code === 'ENOENT') {
        existed = false
      } else {
        throw new Error(`直接删除 Workspace 失败：${errorMessage(error).slice(0, 1_000)}`)
      }
    }
  }

  const warnings = []
  const sourcePaths = [
    ...new Set(repositories.map((repository) => repository.sourcePath).filter(Boolean))
  ]
  for (const sourcePath of sourcePaths) {
    try {
      await store.git(['-C', sourcePath, 'worktree', 'prune'])
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : 'Git worktree 元数据清理失败')
    }
  }
  return { removed: existed, warnings }
}

export async function removeManagedRepositoryCache(store, sourcePath) {
  const target = path.resolve(sourcePath)
  if (path.dirname(target) !== store.cacheRoot) {
    throw new Error('目标不是受管仓库缓存')
  }
  const info = await lstat(target)
  if (info.isSymbolicLink()) {
    throw new Error('受管仓库缓存不能是符号链接')
  }
  await rm(target, { recursive: true, force: false })
}

async function verifyRootIdentity(root, expected) {
  const info = await lstat(root)
  const agents = await lstat(path.join(root, 'AGENTS.md'))
  if (
    (await realpath(root)) !== root ||
    !agents.isFile() ||
    JSON.stringify([info.dev, info.ino, agents.dev, agents.ino]) !==
      JSON.stringify(expected.identity)
  ) {
    throw new Error('Workspace 或原 AGENTS.md 已变化，请重新预检')
  }
}

export async function verifyCleanedRoot(workspace, expected) {
  const root = workspace.workspacePath
  await verifyRootIdentity(root, expected)
  const names = await readdir(root)
  if (names.length !== 1 || names[0] !== 'AGENTS.md') {
    throw new Error(
      `根目录复查未通过：${names.filter((name) => name !== 'AGENTS.md').join('、') || '缺少 AGENTS.md'}`
    )
  }
}
