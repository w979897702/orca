import { readFileSync } from 'node:fs'
import { resolveRoleRouting } from '../../shared/work-items/role-routing.ts'
import { writeAtomically } from './atomic-text-file.mjs'
import os from 'node:os'
import path from 'node:path'
function absolutePath(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${field} 必须为非空路径`)
  }
  const expanded = value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value
  if (!path.isAbsolute(expanded)) {
    throw new Error(`${field} 必须为绝对路径或 ~/ 路径`)
  }
  return path.normalize(expanded)
}

export function readLocalConfig(filename) {
  let text
  try {
    text = readFileSync(filename, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return {
      simulators: { android: [], ios: [] },
      simulatorColors: { android: {}, ios: {} },
      blackSharkDevices: {}
    }
  }
  try {
    return normalizeLocalConfig(JSON.parse(text))
  } catch (error) {
    throw new Error(`本机配置无效（${filename}）：${error.message}`, { cause: error })
  }
}

function normalizeLocalConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('顶层必须为对象')
  }
  const simulators = value.simulators === undefined ? {} : value.simulators
  if (!simulators || typeof simulators !== 'object' || Array.isArray(simulators)) {
    throw new Error('simulators 必须为对象')
  }
  for (const key of Object.keys(simulators)) {
    if (!['android', 'ios'].includes(key)) {
      throw new Error(`未知模拟器平台：${key}`)
    }
  }
  for (const platform of ['android', 'ios']) {
    const entries = simulators[platform] === undefined ? [] : simulators[platform]
    if (
      !Array.isArray(entries) ||
      entries.some(
        (entry) =>
          typeof entry !== 'string' ||
          !entry.trim() ||
          entry !== entry.trim() ||
          entry.length > 160 ||
          entry === 'none' ||
          Array.from(entry).some(
            (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127
          )
      )
    ) {
      throw new Error(
        `simulators.${platform} 必须为非空设备标识数组，标识最长 160 字符且不能为 none`
      )
    }
    if (new Set(entries).size !== entries.length) {
      throw new Error(`simulators.${platform} 存在重复设备标识`)
    }
    simulators[platform] = entries
  }
  const simulatorColors = value.simulatorColors === undefined ? {} : value.simulatorColors
  if (!simulatorColors || typeof simulatorColors !== 'object' || Array.isArray(simulatorColors)) {
    throw new Error('simulatorColors 必须为对象')
  }
  for (const platform of Object.keys(simulatorColors)) {
    if (!['android', 'ios'].includes(platform)) {
      throw new Error(`未知模拟器配色平台：${platform}`)
    }
  }
  for (const platform of ['android', 'ios']) {
    const colors = simulatorColors[platform] === undefined ? {} : simulatorColors[platform]
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
      throw new Error(`simulatorColors.${platform} 必须为对象`)
    }
    for (const [id, hue] of Object.entries(colors)) {
      if (!simulators[platform].includes(id)) {
        throw new Error(`模拟器配色设备不在 ${platform} 名单内：${id}`)
      }
      if (typeof hue !== 'number' || !Number.isFinite(hue) || hue < 0 || hue > 360) {
        throw new Error(`模拟器 ${platform}/${id} 色相必须为 0–360 的数字`)
      }
    }
    simulatorColors[platform] = colors
  }
  const simulatorPool = {}
  for (const platform of ['android', 'ios']) {
    const ids = value.simulatorPool?.[platform] ?? []
    if (
      !Array.isArray(ids) ||
      ids.some((id) => !simulators[platform].includes(id) || id === 'test-me') ||
      new Set(ids).size !== ids.length
    ) {
      throw new Error('simulatorPool 必须使用本平台已登记的专用模拟器')
    }
    simulatorPool[platform] = ids
  }
  const blackSharkDevices = value.blackSharkDevices === undefined ? {} : value.blackSharkDevices
  if (
    !blackSharkDevices ||
    typeof blackSharkDevices !== 'object' ||
    Array.isArray(blackSharkDevices)
  ) {
    throw new Error('blackSharkDevices 必须为设备名到 USB adb serial 的对象')
  }
  const serials = new Set()
  for (const [device, serial] of Object.entries(blackSharkDevices)) {
    if (!simulators.android.includes(device)) {
      throw new Error(`blackSharkDevices 设备未登记在 simulators.android：${device}`)
    }
    if (device === 'test-me' || simulatorPool.android.includes(device)) {
      throw new Error(`blackSharkDevices 设备不能使用 test-me 或专用 AVD 名称：${device}`)
    }
    if (
      typeof serial !== 'string' ||
      !/^[A-Za-z0-9_.-]+$/.test(serial) ||
      serial.startsWith('emulator-') ||
      simulators.android.includes(serial)
    ) {
      throw new Error(`blackSharkDevices 中 ${device} 的 USB adb serial 无效`)
    }
    if (serials.has(serial)) {
      throw new Error(`blackSharkDevices 的 USB adb serial 重复：${serial}`)
    }
    serials.add(serial)
  }
  const extra = {}
  if (value.usbDeviceBindings !== undefined) {
    const bindings = value.usbDeviceBindings
    if (
      !bindings ||
      typeof bindings !== 'object' ||
      Array.isArray(bindings) ||
      Object.values(bindings).some(
        (serial) => typeof serial !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(serial)
      )
    ) {
      throw new Error('usbDeviceBindings 必须为设备名到 USB 序列号的对象')
    }
    extra.usbDeviceBindings = bindings
  }
  for (const key of ['favoriteDevices', 'androidDisableVulkanAvds']) {
    if (value[key] === undefined) {
      continue
    }
    if (
      !Array.isArray(value[key]) ||
      value[key].some((id) => typeof id !== 'string' || !id.trim())
    ) {
      throw new Error(`${key} 必须为设备标识数组`)
    }
    extra[key] = [...new Set(value[key])]
  }
  if (value.deviceAliases !== undefined) {
    if (
      !value.deviceAliases ||
      typeof value.deviceAliases !== 'object' ||
      Array.isArray(value.deviceAliases) ||
      Object.values(value.deviceAliases).some((alias) => typeof alias !== 'string' || !alias.trim())
    ) {
      throw new Error('deviceAliases 必须为设备标识到别名的对象')
    }
    extra.deviceAliases = value.deviceAliases
  }
  return {
    ...extra,
    ...(value.workspaceRoot && {
      workspaceRoot: absolutePath(value.workspaceRoot, 'workspaceRoot')
    }),
    simulators,
    simulatorColors,
    simulatorPool,
    blackSharkDevices,
    ...(value.roleRouting !== undefined && { roleRouting: resolveRoleRouting(value.roleRouting) })
  }
}

export function saveSimulatorSettings(filename, { simulators, simulatorColors }) {
  const current = JSON.parse(readFileSync(filename, 'utf8'))
  const next = { ...current, simulators, simulatorColors }
  if (current.simulatorPool) {
    next.simulatorPool = Object.fromEntries(
      Object.entries(current.simulatorPool).map(([platform, devices]) => [
        platform,
        devices.filter((name) => simulators[platform].includes(name))
      ])
    )
  }
  if (current.blackSharkDevices) {
    next.blackSharkDevices = Object.fromEntries(
      Object.entries(current.blackSharkDevices).filter(([name]) =>
        simulators.android.includes(name)
      )
    )
  }
  const config = normalizeLocalConfig(next)
  writeAtomically(filename, `${JSON.stringify(next, null, 2)}\n`, 0o600)
  return config
}

export function saveDeviceConfig(filename, device, patch) {
  const raw = JSON.parse(readFileSync(filename, 'utf8'))
  const cfg = normalizeLocalConfig(raw)
  const { key, platform, binding, kind, id } = device
  const setMember = (list, member, on) =>
    on ? [...new Set([...list, member])] : list.filter((x) => x !== member)
  if (patch.favorite !== undefined) {
    cfg.favoriteDevices = setMember(cfg.favoriteDevices ?? [], key, patch.favorite)
  }
  if (patch.disableVulkan !== undefined) {
    if (kind !== 'avd') {
      throw new Error('仅 AVD 支持 Vulkan 设置')
    }
    cfg.androidDisableVulkanAvds = setMember(
      cfg.androidDisableVulkanAvds ?? [],
      id,
      patch.disableVulkan
    )
  }
  if (patch.alias !== undefined) {
    cfg.deviceAliases ??= {}
    if (kind === 'usb') {
      delete cfg.deviceAliases[id]
    }
    if (patch.alias.trim()) {
      cfg.deviceAliases[key] = patch.alias.trim()
    } else {
      delete cfg.deviceAliases[key]
    }
  }
  if (
    kind === 'usb' &&
    cfg.blackSharkDevices[binding] === id &&
    binding !== `USB-${id}` &&
    (patch.pool === false || patch.registered === false)
  ) {
    cfg.usbDeviceBindings = { ...cfg.usbDeviceBindings, [binding]: id }
  }
  if (patch.registered === false) {
    cfg.simulators[platform] = setMember(cfg.simulators[platform], binding, false)
    delete cfg.simulatorColors[platform][binding]
    cfg.simulatorPool[platform] = setMember(cfg.simulatorPool[platform], binding, false)
    if (kind === 'usb') {
      delete cfg.blackSharkDevices[binding]
    }
  } else {
    if (patch.registered || patch.pool || patch.hue !== undefined) {
      cfg.simulators[platform] = setMember(cfg.simulators[platform], binding, true)
    }
    if (patch.hue !== undefined) {
      cfg.simulatorColors[platform][binding] = patch.hue
    }
    if (patch.pool !== undefined) {
      if (kind === 'usb') {
        if (patch.pool) {
          cfg.blackSharkDevices[binding] = id
        } else {
          delete cfg.blackSharkDevices[binding]
        }
      } else {
        cfg.simulatorPool[platform] = setMember(cfg.simulatorPool[platform], binding, patch.pool)
      }
    }
  }
  const next = { ...raw, ...cfg }
  const normalized = normalizeLocalConfig(next)
  writeAtomically(filename, `${JSON.stringify(next, null, 2)}\n`, 0o600)
  // 角色路由可能来自独立的 config.json，设备更新只热加载本文件的设备字段。
  const { workspaceRoot: _workspaceRoot, roleRouting: _roleRouting, ...devices } = normalized
  return devices
}
