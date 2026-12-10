import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { buildSwiftCliHelper } from './swift-cli-helper-macos.mjs'

const root = path.resolve(import.meta.dirname, '../../../..')
const sources = ['main.swift', 'WindowControl.swift', 'WindowFrames.swift', 'GlobalHotKey.swift']
export function simulatorWindowBuildIdentity() {
  const hash = createHash('sha256')
  for (const file of [
    ...sources.map((name) => path.join(root, 'native/simulator-window-macos', name)),
    import.meta.filename,
    path.join(import.meta.dirname, 'swift-cli-helper-macos.mjs')
  ]) {
    hash.update(readFileSync(file))
  }
  return hash.digest('hex')
}

export function buildSimulatorWindowApp(parentResources, singleArch = false) {
  if (process.platform !== 'darwin') {
    return
  }
  const contents = path.join(
    parentResources ?? path.join(root, 'native/simulator-window-macos/.build/release'),
    'Orca Simulator Switcher.app/Contents'
  )
  const executable = 'orca-simulator-switcher'
  buildSwiftCliHelper({
    nativeDir: 'simulator-window-macos',
    executable,
    minimumMacOSVersion: '13.4',
    sources,
    argv: [
      ...(singleArch ? ['--single-arch'] : []),
      '--output',
      path.join(contents, 'MacOS', executable)
    ]
  })
  mkdirSync(contents, { recursive: true })
  const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version.split(
    /[+-]/
  )[0]
  writeFileSync(
    path.join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>${executable}</string>
<key>CFBundleIdentifier</key><string>com.stablyai.orca.simulator-switcher</string>
<key>CFBundleName</key><string>Orca Simulator Switcher</string>
<key>CFBundleDisplayName</key><string>Orca Simulator Switcher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>13.4</string>
<key>LSUIElement</key><true/>
</dict></plist>\n`
  )
}

export function buildDevSimulatorWindowApp(appPath) {
  try {
    buildSimulatorWindowApp(path.join(appPath, 'Contents/Resources'), true)
    return true
  } catch (error) {
    console.warn('[orca-dev] 模拟器切窗辅助程序构建失败，将使用基础窗口唤起', error)
    return false
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  buildSimulatorWindowApp()
}
