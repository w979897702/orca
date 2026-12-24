import path from 'node:path'
import { runProcess } from '@orca/process-host'
import { androidSdkPaths } from './simulator-pool.mjs'

export async function command(program, args, input, timeout = 12000) {
  const result = await runProcess({
    program,
    args,
    input,
    timeoutMs: timeout,
    maxOutputBytes: 16 * 1024 * 1024,
    killOnOutputLimit: true,
    captureStdoutAsBytes: true
  })
  if (result.timedOut) {
    throw new Error(`设备请求超时：${path.basename(program)}，请刷新确认操作结果`)
  }
  if (result.code !== 0 || result.outputTruncated) {
    throw new Error(result.stderr.trim() || `设备命令失败：${path.basename(program)}`)
  }
  return result.stdoutBytes
}
export const textCommand = async (...args) => (await command(...args)).toString().trim()
export const simctl = (...args) => {
  if (process.platform !== 'darwin') {
    throw new Error('iOS 模拟器需要 macOS')
  }
  return textCommand(
    '/usr/bin/xcrun',
    ['simctl', ...args],
    undefined,
    args[0] === 'bootstatus' ? 120_000 : undefined
  )
}
export function emulatorPath() {
  return path.join(
    androidSdkPaths().sdk,
    'emulator',
    process.platform === 'win32' ? 'emulator.exe' : 'emulator'
  )
}
export async function iosDevices() {
  if (process.platform !== 'darwin') {
    return []
  }
  const { devices } = JSON.parse(await simctl('list', 'devices', 'available', '--json'))
  return Object.entries(devices)
    .filter(([runtime]) => runtime.includes('.iOS-'))
    .flatMap(([runtime, rows]) =>
      rows.map((d) => ({
        platform: 'ios',
        kind: 'ios',
        id: d.udid,
        name: d.name,
        state: d.state,
        online: d.state === 'Booted',
        version: runtime.split('.').at(-1).replace(/^iOS-/, '').replaceAll('-', '.'),
        model: d.deviceTypeIdentifier?.split('.').at(-1)
      }))
    )
}
export async function avds() {
  return (await textCommand(emulatorPath(), ['-list-avds']))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((name) => ({ platform: 'android', kind: 'avd', id: name, name, online: false }))
}
export async function androidConnections() {
  const [header, ...rows] = (await textCommand(androidSdkPaths().adb, ['devices', '-l'])).split(
    /\r?\n/
  )
  if (!header.startsWith('List of devices attached')) {
    throw new Error('无法确认 ADB 设备列表，请检查连接')
  }
  return rows.filter(Boolean).map((line) => {
    const [serial, state, ...details] = line.trim().split(/\s+/)
    const fields = Object.fromEntries(details.map((v) => v.split(':')))
    const emulator = /^emulator-\d+$/.test(serial) && !fields.usb
    return { serial, state, fields, transport: fields.transport_id, emulator }
  })
}
export async function avdName(serial) {
  const output = await textCommand(androidSdkPaths().adb, ['-s', serial, 'emu', 'avd', 'name'])
  const name = output.split(/\r?\n/)[0]
  if (!name || /^(OK$|KO\b|error:)/.test(name)) {
    throw new Error(`无法确认 ${serial} 的 AVD 名称`)
  }
  return name
}
const phoneInfo = new Map()
async function attached(warnings) {
  const { adb } = androidSdkPaths()
  const rows = await androidConnections()
  return (
    await Promise.all(
      rows.map(async ({ serial, state, fields, transport, emulator }) => {
        if (!serial || !/^\d+$/.test(transport ?? '')) {
          return []
        }
        // 型号和版本仅供展示，避免无响应的设备拖慢刷新。
        const property = (key) =>
          textCommand(adb, ['-t', transport, 'shell', 'getprop', key], undefined, 3000)
        const warn = (error) => warnings.push(`ADB · ${serial} · ${error.message}`)
        const fallback = fields.model?.replaceAll('_', ' ')
        if (emulator) {
          if (state !== 'device') {
            return []
          }
          const [avd, version] = await Promise.allSettled([
            avdName(serial),
            property('ro.build.version.release')
          ])
          if (avd.status === 'rejected') {
            warn(avd.reason)
            return []
          }
          if (version.status === 'rejected') {
            warn(version.reason)
          }
          const name = avd.value
          return [
            {
              platform: 'android',
              kind: 'avd',
              id: name,
              name,
              serial,
              transport,
              online: true,
              version: version.status === 'fulfilled' ? version.value : undefined,
              model: fallback
            }
          ]
        }
        if (!fields.usb && (serial.includes(':') || serial.includes('_adb-tls-'))) {
          return []
        }
        const online = state === 'device'
        let info = phoneInfo.get(serial)
        if (online && info?.transport !== transport) {
          try {
            const [version, model] = await Promise.all([
              property('ro.build.version.release'),
              property('ro.product.model')
            ])
            info = { transport, version, model: model || fallback }
            phoneInfo.set(serial, info)
          } catch (error) {
            warn(error)
            info = { model: fallback }
          }
        }
        return [
          {
            platform: 'android',
            kind: 'usb',
            id: serial,
            name: info?.model ?? serial,
            serial,
            ...info,
            transport,
            online
          }
        ]
      })
    )
  ).flat()
}

export async function scanDevices() {
  const warnings = []
  const result = await Promise.allSettled([iosDevices(), avds(), attached(warnings)])
  return {
    rows: result.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    warnings: warnings.concat(
      result.flatMap((r, i) =>
        r.status === 'rejected' ? [`${['iOS', 'AVD', 'ADB'][i]} · ${r.reason.message}`] : []
      )
    )
  }
}

export function aggregateDevices(rows, config, preferences, leases, pool) {
  const byKey = new Map()
  function add(row) {
    const key = `${row.kind}:${row.id}`
    const previous = byKey.get(key)
    if (previous?.online && row.online && previous.transport !== row.transport) {
      throw new Error(`多个连接报告相同的设备名称：${row.name}`)
    }
    byKey.set(key, { ...previous, ...row, key })
  }
  rows.forEach(add)
  const physical = pool.android.physical
  const usbBindings = { ...physical, ...config.usbDeviceBindings }
  for (const lease of leases) {
    const kind = { usb: 'usb', emulator: 'avd', simulator: 'ios' }[lease.kind]
    if (!byKey.has(`${kind}:${lease.selector}`)) {
      add({
        kind,
        platform: lease.platform,
        id: lease.selector,
        name: lease.device,
        online: false,
        missing: true
      })
    }
  }
  for (const [name, serial] of Object.entries(physical)) {
    if (!byKey.has(`usb:${serial}`)) {
      add({ platform: 'android', kind: 'usb', id: serial, name, online: false })
    }
  }
  for (const platform of ['android', 'ios']) {
    const automatic = platform === 'android' ? pool.android.emulators : pool.ios.simulators
    const registered = config.simulators[platform] ?? []
    for (const name of new Set([...registered, ...automatic])) {
      const serial =
        platform === 'android' &&
        registered.includes(name) &&
        (Object.hasOwn(usbBindings, name)
          ? usbBindings[name]
          : name.startsWith('USB-') && name.slice(4))
      if (serial && !byKey.has(`usb:${serial}`)) {
        add({ platform, kind: 'usb', id: serial, name, online: false })
      }
      if (
        (!serial || automatic.includes(name)) &&
        ![...byKey.values()].some(
          (d) => d.platform === platform && d.kind !== 'usb' && (d.id === name || d.name === name)
        )
      ) {
        add({
          platform,
          kind: platform === 'ios' ? 'ios' : 'avd',
          id: name,
          name,
          online: false,
          missing: true
        })
      }
    }
  }
  return [...byKey.values()].map((d) => {
    const names = config.simulators[d.platform]
    const uniqueName =
      rows.filter((r) => r.platform === d.platform && r.name === d.name && r.id !== d.id).length ===
      0
    const poolAlias =
      d.kind === 'usb' && Object.entries(physical).find(([, serial]) => serial === d.id)?.[0]
    const binding =
      d.kind === 'usb'
        ? (names.find((name) => usbBindings[name] === d.id || name === `USB-${d.id}`) ??
          poolAlias ??
          `USB-${d.id}`)
        : names.includes(d.id) || !uniqueName || !names.includes(d.name)
          ? d.id
          : d.name
    const matches = (id) =>
      [
        binding,
        d.id,
        ...(d.kind === 'usb' ? [poolAlias, `USB-${d.id}`] : uniqueName ? [d.name] : [])
      ].includes(id)
    return {
      ...d,
      name: d.kind === 'usb' ? (poolAlias ?? d.model ?? d.name ?? d.id) : d.name,
      binding,
      registered: names.includes(binding),
      alias:
        (d.kind === 'usb' && config.deviceAliases?.[d.id]) || config.deviceAliases?.[d.key] || '',
      favorite: config.favoriteDevices?.includes(d.key) ?? false,
      disableVulkan: config.androidDisableVulkanAvds?.includes(d.id) ?? false,
      hue: config.simulatorColors?.[d.platform]?.[binding],
      pool:
        d.kind === 'usb'
          ? !!poolAlias
          : (d.kind === 'avd' ? pool.android.emulators : pool.ios.simulators).some(
              (id) => id === d.id || id === d.name
            ),
      works: preferences
        .filter((w) => matches(w[`${d.platform}_simulator`]))
        .map(({ identifier, title }) => ({ identifier, title })),
      lease:
        leases.find(
          (l) =>
            l.platform === d.platform &&
            l.selector === d.id &&
            (l.kind === 'usb') === (d.kind === 'usb')
        ) ?? null
    }
  })
}
