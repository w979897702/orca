import { spawnProcess } from '@orca/process-host'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import {
  aggregateDevices,
  scanDevices,
  command,
  textCommand,
  simctl,
  emulatorPath
} from './device-inventory.mjs'
import { androidClipboard, androidDebug } from './device-android.mjs'
import { readParamiaIdentity } from './paramia-identity.mjs'
import { configurePool } from './device-pool.mjs'
import { saveDeviceConfig } from './local-config.mjs'
import { androidSdkPaths, unlockAndroidPhysicalDevice } from './simulator-pool.mjs'

async function focusIOS(id) {
  if (process.platform !== 'darwin') {
    throw new Error('iOS 模拟器需要 macOS')
  }
  const developer = await textCommand('/usr/bin/xcode-select', ['-p'])
  const hub = path.join(developer, '../Applications/DeviceHub.app')
  return command(
    '/usr/bin/open',
    existsSync(hub)
      ? ['-a', hub, `devices://device/open?id=${encodeURIComponent(id)}`]
      : [
          '-a',
          path.join(developer, 'Applications/Simulator.app'),
          '--args',
          '-CurrentDeviceUDID',
          id
        ]
  )
}
async function androidProcesses(id) {
  const qemu = path.join(androidSdkPaths().sdk, 'emulator/qemu') + path.sep
  const lines = (await textCommand('/bin/ps', ['-axo', 'pid=,args='])).split('\n')
  return lines
    .map((line) => /^\s*(\d+)\s+(.+)$/.exec(line))
    .filter(
      (match) =>
        match && match[2].startsWith(qemu) && /(?:^|\s)-avd\s+(\S+)/.exec(match[2])?.[1] === id
    )
}
async function focusAndroid(device) {
  if (process.platform !== 'darwin') {
    throw new Error('当前主机暂不支持模拟器窗口激活')
  }
  const processes = await androidProcesses(device.id)
  if (processes.length !== 1) {
    throw new Error('未找到唯一的模拟器窗口，请从模拟器应用切换')
  }
  const script =
    "ObjC.import('AppKit'); function run(argv) { const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0])); return app.activateWithOptions(2) }"
  const result = await textCommand('/usr/bin/osascript', [
    '-l',
    'JavaScript',
    '-e',
    script,
    processes[0][1]
  ])
  if (result !== 'true') {
    throw new Error('系统未能激活模拟器窗口')
  }
}
// adb 尚未登记时，桌面和 CLI 也不能为同一 AVD 启动第二个进程。
const launchedAvds = new Set()
export async function avdRunning(id) {
  return (
    launchedAvds.has(id) ||
    (process.platform === 'darwin' && (await androidProcesses(id)).length > 0)
  )
}

export async function controlSimulator(d, action, { background = false } = {}) {
  if (d.missing) {
    throw new Error('本机未找到已登记设备')
  }
  if (d.kind === 'ios') {
    if (action === 'stop') {
      return simctl('shutdown', d.id)
    }
    if (action === 'start' && !d.online) {
      if (d.state !== 'Booting') {
        await simctl('boot', d.id)
      }
      if (background) {
        await simctl('bootstatus', d.id)
        return
      }
    }
    if (action === 'start' || action === 'focus') {
      return background ? undefined : focusIOS(d.id)
    }
  }
  if (d.kind === 'usb' && action === 'unlock' && d.online && d.transport) {
    return unlockAndroidPhysicalDevice(d.serial, {}, d.transport)
  }
  if (d.kind === 'avd') {
    if (action === 'start' && !d.online) {
      if (launchedAvds.has(d.id)) {
        return false
      }
      const child = spawnProcess({
        program: emulatorPath(),
        args: [
          '-avd',
          d.id,
          ...(background ? ['-no-window'] : []),
          ...(d.disableVulkan ? ['-no-snapshot-load', '-feature', '-Vulkan'] : [])
        ],
        detached: true,
        stdio: 'ignore'
      })
      launchedAvds.add(d.id)
      child.once('close', () => launchedAvds.delete(d.id))
      await once(child, 'spawn')
      child.unref()
      return true
    }
    if (action === 'stop') {
      if (!d.online || !d.serial || !d.transport) {
        throw new Error('设备未连接，请刷新')
      }
      return command(androidSdkPaths().adb, ['-s', d.serial, 'emu', 'kill'])
    }
    if (action === 'focus') {
      return focusAndroid(d)
    }
  }
  throw new Error('当前设备状态不支持该操作')
}

export function deviceConsole(store, config, focusWindow, deviceLease) {
  async function inventory(windowWarning) {
    const [{ rows, warnings }, pool, status] = await Promise.all([
      scanDevices(),
      deviceLease.poolGet(),
      deviceLease.status()
    ])
    if (windowWarning) {
      warnings.push(windowWarning)
    }
    const preferences = store.db
      .prepare(`SELECT i.identifier, i.title, w.android_simulator, w.ios_simulator
      FROM workspaces w JOIN work_items i ON i.workspace_id = w.id
      WHERE w.archived_at IS NULL AND i.deleted_at IS NULL AND i.status NOT IN ('done','canceled')
      AND (w.android_simulator IS NOT NULL OR w.ios_simulator IS NOT NULL)`)
      .all()
    return {
      devices: aggregateDevices(rows, config, preferences, status.leases, pool),
      warnings: warnings.concat(status.warnings ?? []),
      pool
    }
  }
  async function list(windowWarning) {
    const { devices, warnings } = await inventory(windowWarning)
    return { devices, warnings }
  }
  async function resolve(target, inventory = undefined) {
    const device = (inventory ?? (await list()).devices).find((d) => d.key === target.key)
    if (!device || (target.transport && target.transport !== device.transport)) {
      throw new Error('设备连接已变化，请刷新列表')
    }
    return device
  }
  return {
    list,
    async control(p) {
      const inventory = (await list()).devices
      const device = await resolve(p, inventory)
      if (
        p.action === 'focus' &&
        process.platform === 'darwin' &&
        device.online &&
        device.kind !== 'usb'
      ) {
        if (
          process.env.ORCA_BACKGROUND_LAUNCH === '1' ||
          process.env.ORCA_E2E_HEADLESS === '1' ||
          process.env.NODE_ENV === 'test'
        ) {
          throw new Error('后台模式不激活窗口')
        }
        if (await focusWindow?.(device.key, inventory)) {
          return
        }
      }
      await controlSimulator(device, p.action)
    },
    async identity(p) {
      const d = await resolve(p)
      if (!d.online) {
        throw new Error('请先启动设备')
      }
      if (d.kind !== 'ios') {
        return androidDebug(d, 'identity')
      }
      return readParamiaIdentity(await simctl('get_app_container', d.id, 'ai.youplot.app', 'data'))
    },
    async debug(p) {
      const d = await resolve(p)
      if (d.kind === 'ios') {
        throw new Error('此操作需要 Android 内部包')
      }
      await androidDebug(d, p.action)
    },
    async clipboard(p, apk) {
      const d = await resolve(p)
      if (!d.online) {
        throw new Error('请先启动设备')
      }
      if (p.direction === 'toDevice' && !p.text) {
        throw new Error('电脑剪贴板没有文本')
      }
      if (d.kind !== 'ios') {
        return androidClipboard(d, p.direction, p.text, apk)
      }
      if (process.platform !== 'darwin') {
        throw new Error('iOS 模拟器需要 macOS')
      }
      const run = (action, input) => command('/usr/bin/xcrun', ['simctl', action, d.id], input)
      if (p.direction === 'toDevice') {
        await run('pbcopy', p.text)
        for (let i = 0; i < 6; i++) {
          await delay(200)
          if ((await run('pbpaste')).toString() === p.text) {
            return ''
          }
        }
        throw new Error('模拟器未确认写入，请检查 Device Hub 剪贴板自动同步')
      }
      return (await run('pbpaste')).toString()
    },
    async configure(p) {
      const { devices, pool } = await inventory()
      const d = await resolve(p, devices)
      const { pool: enabled, ...local } = p.patch
      if (local.disableVulkan !== undefined && d.kind !== 'avd') {
        throw new Error('仅 AVD 支持 Vulkan 设置')
      }
      await configurePool(deviceLease, pool, d, p.patch)
      if (Object.keys(local).length || (d.kind === 'usb' && d.registered && enabled === false)) {
        Object.assign(
          config,
          saveDeviceConfig(
            path.join(path.dirname(store.databasePath), 'local-config.json'),
            d,
            local
          )
        )
      }
    },
    async release(p) {
      if (p.leaseId) {
        await deviceLease.release({ leaseId: p.leaseId, force: true })
      } else {
        const d = await resolve(p)
        await deviceLease.release({ platform: d.platform, selector: d.id, force: true })
      }
      return { status: 'released' }
    }
  }
}
