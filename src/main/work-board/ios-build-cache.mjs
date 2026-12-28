import { runProcess } from '@orca/process-host'
import { PendingCleanup } from './pending-cleanup.mjs'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { runWorkBoardCommand as run } from './work-board-command.mjs'

const limits = { timeout: 15000, maxBuffer: 4 * 1024 * 1024 }
const derivedLock = /^\.(?:Debug|Inhouse|Release)(?:-device|-pkg-[A-Za-z0-9._-]+)?\.dd\.lock$/
const configuration = /^(?:Debug|Inhouse|Release)(?:-device)?$/
const packageBuild = /^Debug-pkg-[A-Za-z0-9._-]+$/

export async function diskBytes(target, signal) {
  if (process.platform === 'win32') {
    throw new Error('当前系统不支持 du 占用估算')
  }
  const { stdout } = await run('/usr/bin/du', ['-sk', target], { ...limits, timeout: 4500, signal })
  const bytes = Number(stdout.split(/\s+/)[0]) * 1024
  if (!Number.isSafeInteger(bytes)) {
    throw new Error('无法读取缓存占用')
  }
  return bytes
}

export function missing(error) {
  if (error.code === 'ENOENT') {
    return null
  }
  throw error
}

// 与 mobile 的 fcntl.flock 互斥。持锁检查占用并原子移走槽位，后续构建只能创建新槽位。
const guard = `
import os, sys, stat, fcntl, subprocess
slot, dev, ino, dest = sys.argv[1:]
if os.path.realpath(slot) != slot:
    sys.exit("槽位路径变化")
locks = {}
def acquire(name, create=False):
    flags = os.O_NOFOLLOW | os.O_NONBLOCK | (os.O_CREAT | os.O_RDWR if create else os.O_RDONLY)
    fd = os.open(os.path.join(slot, name), flags, 0o600)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_nlink != 1 or info.st_size > 16384:
        sys.exit("构建锁文件异常")
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit("构建持有 " + name)
    locks[name] = fd
def slot_locks():
    return {n for n in os.listdir(slot) if n == ".active.lock" or (n.startswith(".") and n.endswith(".dd.lock"))}
if dest or os.path.lexists(os.path.join(slot, ".active.lock")):
    acquire(".active.lock", bool(dest))
for name in slot_locks() - locks.keys():
    acquire(name)
if dest:
    ps = subprocess.check_output(["/bin/ps", "-axww", "-o", "pid=,args="], timeout=4)
    for line in ps.splitlines():
        pid, _, args = line.strip().partition(b' ')
        if pid != str(os.getpid()).encode() and os.fsencode(slot) in args:
            sys.exit("构建进程正在使用槽位")
    files = subprocess.run(["/usr/sbin/lsof", "-nP", "-Fpn", "-u", str(os.getuid())], capture_output=True, timeout=6, check=False)
    if files.returncode not in (0, 1) or (files.returncode == 1 and not files.stdout):
        sys.exit("无法核实槽位内打开的文件")
    for line in files.stdout.splitlines():
        if line.startswith(b'p'):
            pid = line[1:]
        if line.startswith(b'n') and pid != str(os.getpid()).encode() and (line[1:] == os.fsencode(slot) or line[1:].startswith(os.fsencode(slot + '/'))):
            sys.exit("槽位内有打开的文件")
info = os.lstat(slot)
if str(info.st_dev) != dev or str(info.st_ino) != ino or os.path.realpath(slot) != slot:
    sys.exit("槽位已变化")
if slot_locks() != locks.keys() or any(not os.path.samestat(os.fstat(fd), os.lstat(os.path.join(slot, name))) for name, fd in locks.items()):
    sys.exit("槽位构建锁已变化")
if dest:
    os.rename(slot, dest)
`

async function guardSlot(cache, dest = '', signal) {
  await run(
    '/usr/bin/python3',
    ['-I', '-c', guard, cache.path, String(cache.dev), String(cache.ino), dest],
    { ...limits, signal }
  )
}

// 同一次只读预检仅取一次用户进程和打开文件快照，最终移动仍在 flock 内实时核验。
async function readActivity(signal) {
  const { stdout: ps } = await run('/bin/ps', ['-axww', '-o', 'args='], {
    ...limits,
    signal,
    timeout: 4000
  })
  const { code, stdout, timedOut, outputTruncated } = await runProcess({
    program: '/usr/sbin/lsof',
    args: ['-nP', '-Fpn0', '-u', String(process.getuid())],
    signal,
    detached: true,
    terminationBarrier: 'wait-for-posix-group',
    timeoutMs: 6000,
    maxOutputBytes: 32 * 1024 * 1024,
    killOnOutputLimit: true
  })
  signal?.throwIfAborted()
  // macOS 上进程恰好退出时 lsof 可能带着有效输出返回 1。
  if ((code !== 0 && code !== 1) || !stdout || timedOut || outputTruncated) {
    throw new Error('无法核实槽位内打开的文件')
  }
  const files = stdout
    .split('\0')
    .map((field) => field.replace(/^\n/, ''))
    .filter(
      (line) =>
        line.startsWith('n') &&
        (line.includes('/.tmp/ios-derived/') || line.includes('/paramia-ios-nx-'))
    )
    .map((line) => line.slice(1))
  return (slot) => {
    if (ps.includes(slot)) {
      throw new Error('构建进程正在使用槽位')
    }
    if (files.some((file) => file === slot || file.startsWith(`${slot}/`))) {
      throw new Error('槽位内有打开的文件')
    }
  }
}

async function sourceRoot(sourcePath, signal) {
  const source = sourcePath && (await realpath(sourcePath).catch(missing))
  let main = source
  if (source && (await lstat(path.join(source, '.git')).catch(missing))?.isFile()) {
    const { stdout } = await run(
      'git',
      ['-C', source, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      { ...limits, signal }
    )
    main = path.dirname(await realpath(stdout.trimEnd()))
  }
  return { source, main }
}

export function iosCacheSnapshot(signal) {
  const sources = new Map()
  let activity
  let tmp
  return {
    signal,
    tmp: () => (tmp ??= realpath(process.env.TMPDIR || '/tmp')),
    activity: () => (activity ??= readActivity(signal)),
    source(sourcePath) {
      if (!sources.has(sourcePath)) {
        sources.set(sourcePath, sourceRoot(sourcePath, signal))
      }
      return sources.get(sourcePath)
    }
  }
}

async function inspectSlot(target, checkout, modern, snapshot) {
  const { signal } = snapshot
  signal?.throwIfAborted()
  const root = await lstat(target).catch(missing)
  if (!root) {
    return null
  }
  const cache = {
    path: target,
    bytes: null,
    signature: '',
    reason: '',
    dev: root.dev,
    ino: root.ino,
    modified: root.mtimeMs
  }
  try {
    if (
      !root.isDirectory() ||
      root.uid !== process.getuid() ||
      (await realpath(target)) !== target
    ) {
      throw new Error('目录类型、路径或所有者不符')
    }
    // 所有槽位先等同一份快照，避免 ps 把并发的预检命令当成构建进程。
    const checkActivity = await snapshot.activity()
    const configs = await readdir(target)
    const identity = [root.dev, root.ino, root.mtimeMs]
    let ownerMatches = false
    let confirmed = false
    // 先检查 .checkout_path，包测试的工程路径要按已确认的工作树判断。
    for (const name of configs.sort()) {
      const file = path.join(target, name)
      const config = await lstat(file)
      if (
        config.isFile() &&
        (['.active.lock', '.last_used', '.checkout_path'].includes(name) || derivedLock.test(name))
      ) {
        if (config.nlink !== 1 || config.uid !== root.uid || config.size > 16384) {
          throw new Error('槽位记录异常')
        }
        identity.push(name, config.ino, config.mtimeMs)
        if (name === '.checkout_path') {
          if ((await readFile(file, 'utf8')).trimEnd() !== checkout) {
            throw new Error('槽位不属于当前工作树')
          }
          ownerMatches = modern
          confirmed = modern
        }
        continue
      }
      const isPackage = packageBuild.test(name)
      if (!config.isDirectory() || (!configuration.test(name) && !isPackage)) {
        throw new Error('存在未识别的构建目录或文件')
      }
      identity.push(name, config.ino, config.mtimeMs)
      const plist = path.join(file, 'info.plist')
      const stat = await lstat(plist).catch(missing)
      if (!stat && ownerMatches) {
        continue
      }
      if (!stat?.isFile()) {
        throw new Error('缺少 Xcode 工程记录')
      }
      const { stdout } = await run(
        '/usr/bin/plutil',
        ['-extract', 'WorkspacePath', 'raw', '-o', '-', plist],
        { ...limits, signal }
      )
      const project = stdout.trimEnd()
      const inPackage =
        isPackage &&
        ownerMatches &&
        path.isAbsolute(project) &&
        path.resolve(project).startsWith(checkout + path.sep)
      if (!inPackage && project !== path.join(checkout, 'ios', 'paramia-ios.xcodeproj')) {
        throw new Error('Xcode 工程路径与登记工作树不一致')
      }
      confirmed = true
      identity.push(stat.ino, stat.mtimeMs)
    }
    if (!confirmed) {
      throw new Error('无法确认缓存归属')
    }
    const { stdout } = await run(
      '/usr/bin/find',
      ['-P', target, '-name', '.git', '-print', '-quit'],
      { ...limits, signal }
    )
    if (stdout) {
      throw new Error('缓存内含 Git 仓库')
    }
    await guardSlot(cache, '', signal)
    checkActivity(target)
    cache.bytes = await diskBytes(target, signal)
    cache.signature = JSON.stringify(identity)
  } catch (error) {
    signal?.throwIfAborted()
    cache.reason = `iOS 构建缓存暂不能清理：${error.message.trim().slice(0, 300)}`
  }
  return cache
}

async function iosCacheCandidates(repository, workspacePath, snapshot) {
  snapshot.signal?.throwIfAborted()
  const { worktreePath, sourcePath } = repository
  if (
    process.platform !== 'darwin' ||
    !path.isAbsolute(worktreePath) ||
    path.dirname(worktreePath) !== workspacePath
  ) {
    return []
  }
  const tree = await lstat(worktreePath).catch(missing)
  if (tree && !tree.isDirectory()) {
    throw new Error('工作树不是普通目录，无法确认缓存归属')
  }
  const checkout = (await realpath(worktreePath).catch(missing)) ?? worktreePath
  const hash = (name) => createHash('sha1').update(name).digest('hex').slice(0, 12)
  const tmp = await snapshot.tmp()
  const candidates = []
  const { source, main } = await snapshot.source(sourcePath)
  if (source) {
    if (checkout === main || checkout === source) {
      throw new Error('工作树与源仓重叠')
    }
    candidates.push([path.join(main, '.tmp', 'ios-derived', hash(checkout)), checkout, true])
  }
  for (const value of new Set([checkout, worktreePath])) {
    candidates.push([path.join(tmp, `paramia-ios-nx-${hash(value)}`), value, false])
  }
  return candidates
}

export async function previewIosBuildCaches(repository, workspacePath, snapshot) {
  let slots
  if (repository.status === 'cleaned') {
    slots = []
    for (const candidate of await iosCacheCandidates(repository, workspacePath, snapshot)) {
      if (await lstat(candidate[0]).catch(missing)) {
        slots.push(candidate)
      }
    }
    if (!slots.length) {
      return []
    }
  }
  return inspectIosBuildCaches(repository, workspacePath, snapshot, undefined, slots)
}

export async function inspectIosBuildCaches(
  repository,
  workspacePath,
  snapshot = iosCacheSnapshot(),
  onlyPath,
  knownCandidates
) {
  const { worktreePath } = repository
  const candidates =
    knownCandidates ?? (await iosCacheCandidates(repository, workspacePath, snapshot))
  const caches = []
  for (const [target, owner, modern] of candidates) {
    if (!onlyPath || onlyPath === target) {
      const cache = await inspectSlot(target, owner, modern, snapshot)
      if (cache) {
        caches.push({ ...cache, worktreePath })
      }
    }
  }
  return caches
}

export async function verifyIosBuildCache(cache, workspace, snapshot = iosCacheSnapshot()) {
  const repository = workspace.repositories.find((r) => r.worktreePath === cache.worktreePath)
  const current = (
    await inspectIosBuildCaches(repository, workspace.workspacePath, snapshot, cache.path)
  ).find((c) => c.path === cache.path)
  if (current?.reason) {
    throw new Error(current.reason)
  }
  if (!current || current.signature !== cache.signature || current.bytes !== cache.bytes) {
    throw new Error('iOS 构建缓存已变化，请重新预检')
  }
  // 只把本次复核通过的槽位交给移动阶段，最终持锁检查不能由调用者跳过。
  return async (assertCurrent, pending) => {
    const parent = path.dirname(cache.path)
    const queue = pending ?? new PendingCleanup(path.join(parent, '.orca-cleanup'))
    await queue.stage(cache, parent, async (dest) => {
      const info = await lstat(cache.path)
      if (info.mtimeMs !== cache.modified) {
        throw new Error('iOS 构建缓存已变化，请重新预检')
      }
      assertCurrent()
      await guardSlot(cache, dest)
    })
  }
}

export async function removeIosBuildCache(cache, workspace, assertCurrent, pending) {
  const remove = await verifyIosBuildCache(cache, workspace)
  await remove(assertCurrent, pending)
}
