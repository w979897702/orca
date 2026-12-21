import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, globSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { assertPackagedNativeVariantsInstalled } from '../../../packaged-runtime-node-modules.cjs'

export function createLocalBuildVersion(baseVersion, timestamp, commit) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(baseVersion)) {
    throw new Error(`Package version is not valid semver: ${baseVersion}`)
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new Error('Local build timestamp is invalid.')
  }
  const sanitizedCommit = commit.replace(/[^0-9A-Za-z-]/g, '').slice(0, 12)
  if (!sanitizedCommit) {
    throw new Error('Git commit identity is empty.')
  }
  const suffix = `local.${timestamp}.${sanitizedCommit}`
  return baseVersion.includes('-') ? `${baseVersion}.${suffix}` : `${baseVersion}-${suffix}`
}

export function getLocalBuildIdentity() {
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    encoding: 'utf8'
  }).trim()
  return {
    commit,
    version: createLocalBuildVersion(packageJson.version, Date.now(), commit)
  }
}

export function buildMacLocalElectronBuilderArgs({
  env = process.env,
  hostArch = process.arch,
  extraArgs = []
} = {}) {
  const args = [
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    '--mac'
  ]
  const hasExplicitArch = extraArgs.some(
    (arg) => arg === '--x64' || arg === '--arm64' || arg === '--universal'
  )
  const configuredBunAot = env.ORCA_BUNDLED_BUN_AOT_RUNTIME?.trim()
  // Restrict to host arch unless the configured path explicitly provides both macOS slices.
  // Explicit target names (`dmg zip`) prevent electron-builder from expanding `mac.target` back to both arches.
  if (!hasExplicitArch && configuredBunAot && !configuredBunAot.includes('${arch}')) {
    const resolved = resolve(configuredBunAot)
    const hasBothMacSlices =
      existsSync(resolved) &&
      lstatSync(resolved).isDirectory() &&
      existsSync(join(resolved, 'orca-runtime-darwin-x64')) &&
      existsSync(join(resolved, 'orca-runtime-darwin-arm64'))
    if (!hasBothMacSlices && (hostArch === 'x64' || hostArch === 'arm64')) {
      args.push('dmg', 'zip', `--${hostArch}`)
    }
  }
  args.push(...extraArgs)
  return args
}

function stage(label, args, env = process.env) {
  const started = performance.now()
  execFileSync('pnpm', args, { stdio: 'inherit', env })
  console.log(`[build:mac] ${label} ${((performance.now() - started) / 1000).toFixed(2)} 秒`)
}

function nativeFingerprint(env) {
  const inputs = globSync(
    [
      'native/*-macos/**/*.swift',
      'native/*-macos/Package.resolved',
      'config/scripts/native-build/macos/*.mjs',
      'config/scripts/native-build/posix/build-provider-exec.mjs',
      'config/scripts/native-build/composition/build-native-for-platform.mjs',
      'resources/build/entitlements.computer-use.mac.plist',
      'resources/build/icon.icns'
    ],
    { exclude: (path) => path.endsWith('/.build') }
  )
  const outputs = globSync('native/*-macos/.build/release/**/*', { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
  const digest = createHash('sha256')
  digest.update(
    JSON.stringify([
      process.arch,
      env.CSC_NAME,
      env.ORCA_COMPUTER_MACOS_BUNDLE_ID,
      env.ORCA_COMPUTER_MACOS_SIGN_IDENTITY,
      JSON.parse(readFileSync('package.json')).version,
      execFileSync('xcrun', ['swiftc', '--version'], { encoding: 'utf8' }),
      execFileSync('xcrun', ['--show-sdk-path'], { encoding: 'utf8' })
    ])
  )
  for (const path of [...inputs, ...outputs].sort()) {
    digest.update(path).update('\0').update(readFileSync(path))
  }
  return digest.digest('hex')
}

function buildNative(env) {
  const stamp = 'node_modules/.cache/orca-mac-local/native.sha256'
  const reuse = existsSync(stamp) && readFileSync(stamp, 'utf8') === nativeFingerprint(env)
  stage('原生组件', ['run', 'build:native'], {
    ...env,
    ORCA_REUSE_MACOS_NATIVE_HELPERS: reuse ? '1' : '0'
  })
  if (!reuse) {
    mkdirSync(dirname(stamp), { recursive: true })
    writeFileSync(stamp, nativeFingerprint(env))
  }
}

function localSigningIdentity() {
  const identities = execFileSync(
    '/usr/bin/security',
    ['find-identity', '-v', '-p', 'codesigning'],
    { encoding: 'utf8' }
  )
  const selected = identities
    .split('\n')
    .find(
      (line) =>
        line.includes('"Apple Development:') &&
        (!process.env.CSC_NAME || line.includes(process.env.CSC_NAME))
    )
  const hash = selected?.match(/\b[A-F0-9]{40}\b/)?.[0]
  if (!hash) {
    throw new Error('钥匙串中找不到可用的 Apple Development 签名身份。')
  }
  return hash
}

function packageMac({ appOnly, withTypecheck }) {
  if (process.platform !== 'darwin' || !['x64', 'arm64'].includes(process.arch)) {
    throw new Error('本机打包需要 arm64 或 x64 macOS。')
  }
  const target = []
  const env = { ...process.env }
  if (appOnly) {
    if (['ORCA_MAC_RELEASE', 'ORCA_MAC_HOURLY', 'ORCA_MAC_ADHOC'].some((key) => env[key] === '1')) {
      throw new Error('本机快速构建不能启用发布渠道。')
    }
    env.CSC_NAME = localSigningIdentity()
    if (withTypecheck) {
      stage('类型检查', ['run', 'typecheck'], env)
    }
    stage('桌面资源', ['run', 'build:desktop:assets'], env)
    buildNative(env)
    stage('Electron 运行时', ['run', 'ensure:electron-runtime'], env)
    target.push('dir', `--${process.arch}`)
    // electron-builder 默认省略 x64 的目录后缀。
    if (process.arch === 'x64') {
      target.push('-c.mac.defaultArch=arm64')
    }
  } else if (!hasOtherArchitecture()) {
    // 只传架构时，electron-builder 仍从配置补回 DMG / ZIP 的另一个架构。
    target.push('dmg', 'zip', `--${process.arch}`)
  }
  const identity = getLocalBuildIdentity()
  const version = env.ORCA_LOCAL_BUILD_VERSION?.trim() || identity.version
  console.log(`[build:mac] local update version ${version}`)
  stage('打包和签名', buildMacLocalElectronBuilderArgs({ env, extraArgs: target }), {
    ...env,
    ORCA_BUILD_COMMIT: env.ORCA_BUILD_COMMIT?.trim() || identity.commit,
    ORCA_LOCAL_BUILD_VERSION: version
  })
}

function hasOtherArchitecture() {
  const other = process.arch === 'arm64' ? 'x64' : 'arm64'
  if (!existsSync(`node_modules/@agent-browser/cli-darwin-${other}/bin/agent-browser`)) {
    return false
  }
  try {
    assertPackagedNativeVariantsInstalled('darwin', other)
    return true
  } catch (error) {
    if (!error.message.startsWith(`Packaging darwin/${other} requires native variants`)) {
      throw error
    }
    console.log(`[build:mac] ${error.message}`)
    return false
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  if (args.some((arg) => !['--local-app', '--with-typecheck'].includes(arg))) {
    throw new Error(`未知构建参数 ${args.join(' ')}`)
  }
  packageMac({
    appOnly: args.includes('--local-app'),
    withTypecheck: args.includes('--with-typecheck')
  })
}
