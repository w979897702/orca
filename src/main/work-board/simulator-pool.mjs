import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { runWorkBoardCommand as execute } from './work-board-command.mjs'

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

async function runPhysicalDeviceCommands(selector, physical, commands, transport) {
  if (!selector || (!transport && !Object.values(physical).includes(selector))) {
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

export function unlockAndroidPhysicalDevice(selector, physical, transport = undefined) {
  return runPhysicalDeviceCommands(
    selector,
    physical,
    [
      ['input', 'keyevent', 'KEYCODE_WAKEUP'],
      ['wm', 'dismiss-keyguard']
    ],
    transport
  )
}
