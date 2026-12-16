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
async function focusAndroid(device) {
  if (process.platform !== 'darwin') {
    throw new Error('当前主机暂不支持模拟器窗口激活')
  }
  const qemu = path.join(androidSdkPaths().sdk, 'emulator/qemu') + path.sep
  const lines = (await textCommand('/bin/ps', ['-axo', 'pid=,args='])).split('\n')
  const processes = lines
    .map((line) => /^\s*(\d+)\s+(.+)$/.exec(line))
    .filter(
      (match) =>
        match &&
        match[2].startsWith(qemu) &&
        /(?:^|\s)-avd\s+(\S+)/.exec(match[2])?.[1] === device.id
    )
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
async function control(d, action, config) {
  if (d.missing) {
    throw new Error('本机未找到已登记设备')
  }
  if (d.kind === 'ios') {
    if (action === 'stop') {
      return simctl('shutdown', d.id)
    }
    if (action === 'start' && !d.online) {
      await simctl('boot', d.id)
    }
    if (action === 'start' || action === 'focus') {
      return focusIOS(d.id)
    }
  }
  if (d.kind === 'usb' && action === 'unlock' && d.online && d.transport) {
    return unlockAndroidPhysicalDevice(d.serial, config, d.transport)
  }
  if (d.kind === 'avd') {
    if (action === 'start' && !d.online) {
      const child = spawnProcess({
        program: emulatorPath(),
        args: [
          '-avd',
          d.id,
          ...(d.disableVulkan ? ['-no-snapshot-load', '-feature', '-Vulkan'] : [])
        ],
        detached: true,
        stdio: 'ignore'
      })
      await once(child, 'spawn')
      child.unref()
      return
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

export function deviceConsole(store, config, focusWindow) {
  async function list(windowWarning) {
    const { rows, warnings } = await scanDevices()
    if (windowWarning) {
      warnings.push(windowWarning)
    }
    const locks = store.db
      .prepare(`SELECT l.platform,l.simulator_id,w.identifier,w.title FROM simulator_locks l
      JOIN work_items w ON w.workspace_id=l.workspace_id WHERE w.deleted_at IS NULL`)
      .all()
    const leases = store.db
      .prepare(
        'SELECT platform,device,selector,work_id AS workId,owner,lease_id AS leaseId,created_at AS createdAt FROM simulator_leases'
      )
      .all()
    return { devices: aggregateDevices(rows, config, locks, leases), warnings }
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
      await control(device, p.action, config)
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
      const d = await resolve(p)
      Object.assign(
        config,
        saveDeviceConfig(
          path.join(path.dirname(store.databasePath), 'local-config.json'),
          d,
          p.patch
        )
      )
    },
    async release(p) {
      const d = await resolve(p)
      if (d.lease?.leaseId !== p.leaseId) {
        throw new Error('租约已变化，请刷新列表')
      }
      return store.releaseSimulator(d.lease.workId, d.lease.owner, d.platform, p.leaseId)
    }
  }
}
