import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { runWorkBoardCommand as execute } from './work-board-command.mjs'
async function output(binary, ...args) {
  const { stdout } = await execute(binary, args, { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 })
  return stdout.trim()
}

export function androidSdkPaths() {
  const sdk =
    [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].find(
      (dir) => dir && existsSync(dir)
    ) ??
    (process.platform === 'darwin'
      ? path.join(homedir(), 'Library/Android/sdk')
      : process.platform === 'win32'
        ? path.join(
            process.env.LOCALAPPDATA || path.join(homedir(), 'AppData/Local'),
            'Android/Sdk'
          )
        : path.join(homedir(), 'Android/Sdk'))
  return {
    sdk,
    adb: path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb')
  }
}

// 同一真机的领取请求依次亮屏、解锁，避免并发请求交错执行 adb 命令。
const screenOperations = new Map()

async function runPhysicalDeviceCommands(selector, localConfig, commands, transport) {
  if (
    !selector ||
    (!transport && !Object.values(localConfig.blackSharkDevices ?? {}).includes(selector))
  ) {
    return
  }
  const { adb } = androidSdkPaths()
  const previous = screenOperations.get(selector) ?? Promise.resolve()
  const operation = previous
    .catch(() => {})
    .then(async () => {
      try {
        for (const command of commands) {
          await execute(
            adb,
            [...(transport ? ['-t', transport] : ['-s', selector]), 'shell', ...command],
            { timeout: 5_000 }
          )
        }
      } catch (error) {
        if (transport) {
          throw error
        }
        // 设备可能已离线，屏幕操作失败不影响已生效的租约。
      }
    })
  screenOperations.set(selector, operation)
  try {
    await operation
  } finally {
    if (screenOperations.get(selector) === operation) {
      screenOperations.delete(selector)
    }
  }
}

export function unlockAndroidPhysicalDevice(selector, localConfig, transport = undefined) {
  return runPhysicalDeviceCommands(
    selector,
    localConfig,
    [
      ['input', 'keyevent', 'KEYCODE_WAKEUP'],
      ['wm', 'dismiss-keyguard']
    ],
    transport
  )
}

export async function simulatorCandidates(platform, localConfig) {
  const pool = localConfig.simulatorPool?.[platform] ?? []
  const blackSharkDevices =
    platform === 'android' ? Object.entries(localConfig.blackSharkDevices ?? {}) : []
  if (!pool.length && !blackSharkDevices.length) {
    return []
  }
  if (platform === 'ios') {
    if (process.platform !== 'darwin') {
      throw new Error('iOS 模拟器需要 macOS 主机')
    }
    const inventory = JSON.parse(
      await output('/usr/bin/xcrun', 'simctl', 'list', 'devices', 'available', '--json')
    )
    const devices = Object.values(inventory.devices).flat()
    return pool.flatMap((device) => {
      const matches = devices.filter((row) => row.udid === device || row.name === device)
      if (
        matches.length !== 1 ||
        !['Booted', 'Shutdown'].includes(matches[0].state) ||
        matches[0].name === 'test-me'
      ) {
        return []
      }
      return [{ device, selector: matches[0].udid }]
    })
  }
  const { sdk, adb } = androidSdkPaths()
  const devices = (await output(adb, 'devices', '-l'))
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
  const preferred = blackSharkDevices.flatMap(([device, serial]) => {
    const online = devices.some(
      ([id, state, ...details]) =>
        id === serial && state === 'device' && details.some((field) => field.startsWith('usb:'))
    )
    return online ? [{ device, selector: serial }] : []
  })
  if (!pool.length) {
    return preferred
  }
  const installed = (
    await output(
      path.join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator'),
      '-list-avds'
    )
  ).split(/\r?\n/)
  const running = devices.filter(([id]) => id.startsWith('emulator-'))
  const activeNames = new Set()
  for (const [serial, state] of running) {
    if (state !== 'device') {
      return preferred
    }
    const name = (await output(adb, '-s', serial, 'emu', 'avd', 'name')).split(/\r?\n/)[0].trim()
    if (!installed.includes(name) || activeNames.has(name)) {
      return preferred
    }
    activeNames.add(name)
  }
  return preferred.concat(
    pool
      .filter((device) => device !== 'test-me' && installed.includes(device))
      .map((device) => ({ device, selector: device }))
  )
}
