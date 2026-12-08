import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const installedApp = '/Applications/Orca.app'
const cache = join(homedir(), 'Library/Caches/local.orca.install')
const jobPrefix = 'local.orca.install.'
const pendingJob = join(cache, 'pending-cdhash')

export function verifiedSignature(app) {
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
  const result = spawnSync('/usr/bin/codesign', ['-dvvv', app], { encoding: 'utf8' })
  if (result.error || result.status !== 0) {
    throw result.error ?? new Error(result.stderr)
  }
  const cdhash = result.stderr.match(/^CDHash=([a-f0-9]{40})$/m)?.[1]
  const authority = result.stderr.match(/^Authority=(.+)$/m)?.[1]
  if (!cdhash) {
    throw new Error(`${app} 缺少 CDHash。`)
  }
  return { cdhash, authority }
}

export function createInstallPlist(cdhash, previousHash, jobDir) {
  if (cdhash === previousHash) {
    return null
  }
  return {
    Label: jobPrefix + cdhash,
    RunAtLoad: true,
    KeepAlive: false,
    ProgramArguments: [
      process.execPath,
      join(jobDir, 'install.mjs'),
      '--replace',
      cdhash,
      previousHash
    ],
    StandardOutPath: join(jobDir, 'install.log'),
    StandardErrorPath: join(jobDir, 'install.log')
  }
}

function readJob(label) {
  const service = `gui/${process.getuid()}/${label}`
  const result = spawnSync('/bin/launchctl', ['print', service], { encoding: 'utf8' })
  if (result.status !== 0) {
    if (result.stderr?.includes('Could not find service')) {
      return null
    }
    throw result.error ?? new Error(result.stderr)
  }
  return result.stdout
}

async function waitForJob(label) {
  const cdhash = label.slice(jobPrefix.length)
  for (;;) {
    const state = readJob(label)
    if (!state) {
      throw new Error(`找不到已登记的安装任务 ${label}`)
    }
    if (/^\tstate = not running$/m.test(state)) {
      if (!/^\tlast exit code = 0$/m.test(state)) {
        throw new Error(`安装任务退出异常，请查看 ${join(cache, cdhash, 'install.log')}\n${state}`)
      }
      requireHash(installedApp, cdhash)
      console.log(`[install:mac] 安装完成，CDHash=${cdhash}`)
      return
    }
    await setTimeout(500)
  }
}

async function finishPendingJob(label) {
  try {
    await waitForJob(label)
  } finally {
    rmSync(pendingJob, { force: true })
  }
}

function requireHash(path, expected) {
  if (verifiedSignature(path).cdhash !== expected) {
    throw new Error(`${path} 的 CDHash 已变化。`)
  }
}

function replace(cdhash, previousHash) {
  if (![cdhash, previousHash].every((hash) => /^[a-f0-9]{40}$/.test(hash))) {
    throw new Error('无效的安装任务 CDHash。')
  }
  const staged = `${installedApp}.new.${cdhash}`
  const current = verifiedSignature(installedApp).cdhash
  if (current === cdhash) {
    return
  }
  if (current !== previousHash) {
    throw new Error('已安装版本发生变化，请重新构建安装。')
  }
  requireHash(staged, cdhash)
  const swap = join(import.meta.dirname, 'swap-local-app')
  const reopen = () => execFileSync('/usr/bin/open', ['-g', '-a', installedApp])
  try {
    execFileSync(swap, [staged, installedApp, '--quit'], { stdio: 'inherit' })
  } catch (error) {
    reopen()
    throw error
  }
  try {
    requireHash(installedApp, cdhash)
    reopen()
  } catch (error) {
    execFileSync(swap, [staged, installedApp], { stdio: 'inherit' })
    requireHash(installedApp, previousHash)
    reopen()
    throw error
  }
  rmSync(staged, { recursive: true })
}

async function installCandidate(candidate, cdhash) {
  const previousHash = verifiedSignature(installedApp).cdhash
  const jobDir = join(cache, cdhash)
  const plist = createInstallPlist(cdhash, previousHash, jobDir)
  if (!plist) {
    console.log(`[install:mac] 已安装相同构建，跳过覆盖和重启，CDHash=${cdhash}`)
    return
  }
  if (!readJob(plist.Label)) {
    mkdirSync(jobDir, { recursive: true, mode: 0o700 })
    const staged = `${installedApp}.new.${cdhash}`
    if (!existsSync(staged)) {
      try {
        execFileSync('/usr/bin/ditto', [candidate, staged])
        requireHash(staged, cdhash)
      } catch (error) {
        rmSync(staged, { recursive: true, force: true })
        throw error
      }
    } else {
      requireHash(staged, cdhash)
    }
    copyFileSync(import.meta.filename, join(jobDir, 'install.mjs'))
    execFileSync('/usr/bin/xcrun', [
      'swiftc',
      join(import.meta.dirname, 'swap-local-app.swift'),
      '-o',
      join(jobDir, 'swap-local-app')
    ])
    const path = join(jobDir, 'install.plist')
    const xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], {
      input: JSON.stringify(plist)
    })
    writeFileSync(path, xml, { mode: 0o600 })
    // Orca 退出时构建终端可能消失。恢复时先读取这次任务的结果，再决定是否重新构建。
    writeFileSync(`${pendingJob}.tmp`, cdhash, { mode: 0o600 })
    renameSync(`${pendingJob}.tmp`, pendingJob)
    const result = spawnSync('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, path], {
      encoding: 'utf8'
    })
    if (result.status !== 0 && !readJob(plist.Label)) {
      throw result.error ?? new Error(result.stderr)
    }
  }
  await finishPendingJob(plist.Label)
}

async function buildAndInstall(args) {
  if (!args.includes('--build-only')) {
    if (existsSync(pendingJob)) {
      const cdhash = readFileSync(pendingJob, 'utf8')
      if (!/^[a-f0-9]{40}$/.test(cdhash)) {
        throw new Error(`安装恢复记录无效：${pendingJob}`)
      }
      const label = jobPrefix + cdhash
      const current = verifiedSignature(installedApp).cdhash
      console.log(`[install:mac] 恢复 ${label}，已安装 CDHash=${current}`)
      if (readJob(label)) {
        return finishPendingJob(label)
      }
      rmSync(pendingJob)
      if (current === cdhash) {
        return
      }
    }
    const jobs = execFileSync('/bin/launchctl', ['list'], { encoding: 'utf8' })
    for (const [, name] of jobs.matchAll(/\t(local\.orca\.install\.[a-f0-9]{40})$/gm)) {
      const state = readJob(name)
      if (state && !/^\tstate = not running$/m.test(state)) {
        console.log(
          `[install:mac] 已安装 CDHash=${verifiedSignature(installedApp).cdhash}，等待 ${name}`
        )
        return waitForJob(name)
      }
    }
  }
  execFileSync(
    'pnpm',
    ['run', 'build:mac:local-app', ...args.filter((arg) => arg === '--with-typecheck')],
    { stdio: 'inherit' }
  )
  const candidate = resolve(`dist/mac-${process.arch}/Orca.app`)
  const started = performance.now()
  const { cdhash, authority } = verifiedSignature(candidate)
  if (!authority?.startsWith('Apple Development:')) {
    throw new Error(`候选包需要 Apple Development 签名，当前身份为 ${authority ?? 'ad hoc'}。`)
  }
  console.log(
    `[install:mac] 严格校验 ${((performance.now() - started) / 1000).toFixed(2)} 秒，${authority}，CDHash=${cdhash}`
  )
  if (!args.includes('--build-only')) {
    await installCandidate(candidate, cdhash)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  if (process.platform !== 'darwin') {
    throw new Error('本机覆盖安装需要 macOS。')
  }
  if (args[0] === '--replace') {
    replace(args[1], args[2])
  } else if (args[0] === '--prepare') {
    await buildAndInstall(args.slice(1))
  } else {
    if (args.some((arg) => !['--build-only', '--with-typecheck'].includes(arg))) {
      throw new Error(`未知安装参数 ${args.join(' ')}`)
    }
    mkdirSync(cache, { recursive: true, mode: 0o700 })
    execFileSync(
      '/usr/bin/lockf',
      [
        '-k',
        join(cache, 'prepare.lock'),
        process.execPath,
        import.meta.filename,
        '--prepare',
        ...args
      ],
      { stdio: 'inherit' }
    )
  }
}
