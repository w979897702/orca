import { describe, expect, it } from 'vitest'
import { writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { tempRoot } from './work-board-service.fixture'
import { aggregateDevices } from './device-inventory.mjs'
import { readLocalConfig, saveDeviceConfig } from './local-config.mjs'
import { parseParamiaIdentity } from './paramia-identity.mjs'

import { deviceConsoleHotkeyMode } from './simulator-window-state'

describe('设备控制台', () => {
  it('按有效区、最后写入和到期时间解析 MMKV，保留 64 位标识', () => {
    const field = (b: Buffer) =>
      Buffer.concat([
        Buffer.from(b.length < 128 ? [b.length] : [(b.length & 127) | 128, b.length >> 7]),
        b
      ])
    const entry = (key: string, value: string, expires = 0) => {
      const tail = Buffer.alloc(4)
      tail.writeUInt32LE(expires)
      return Buffer.concat([
        field(Buffer.from(key)),
        field(Buffer.concat([field(Buffer.from(value)), tail]))
      ])
    }
    const records = Buffer.concat([
      entry('device_id', '123'),
      entry('device_id', '456', 100),
      entry(
        'auth_session_v1',
        '{"version":1,"isAnonymous":false,"session":{"accountType":"user","accountStatus":"active","userID":9223372036854775807,"deviceID":9223372036854775806}}'
      )
    ])
    const crc = Buffer.alloc(32)
    crc.writeUInt32LE(4 + records.length, 28)
    const file = Buffer.concat([Buffer.alloc(8), records, entry('device_id', '789')])
    expect(parseParamiaIdentity(file, crc, 101)).toEqual({
      uid: '9223372036854775807',
      did: '9223372036854775806'
    })
    expect(parseParamiaIdentity(file, crc, 90).did).toBe('456')
    expect(() => parseParamiaIdentity(file.subarray(0, 20), crc, 100)).toThrow()
  })
  it('跨平台同名设备只关联本平台的偏好和租约', () => {
    const cfg = {
      simulators: { ios: ['Pixel'], android: ['Pixel'] }
    }
    const android = { platform: 'android', kind: 'avd', id: 'Pixel', name: 'Pixel', online: true }
    const ios = { platform: 'ios', kind: 'ios', id: 'abc', name: 'Pixel', online: false }
    const preference = { ios_simulator: 'abc', identifier: 'WORK-1', title: '验收' }
    const lease = {
      platform: 'android',
      kind: 'emulator',
      source: 'botmux',
      workId: null,
      device: 'Pixel',
      selector: 'Pixel',
      leaseId: 'lease-1'
    }
    const [a, i] = aggregateDevices([android, ios], cfg, [preference], [lease], {
      android: { physical: {}, emulators: ['Pixel'] },
      ios: { simulators: [] }
    })
    expect([a.lease, a.works, a.pool]).toEqual([lease, [], true])
    expect([i.lease, i.works, i.binding]).toEqual([
      null,
      [{ identifier: 'WORK-1', title: '验收' }],
      'Pixel'
    ])
  })
  it('同型号 USB 真机分别使用序列号匹配的别名和黑鲨登记名', () => {
    const serials = ['11d820e', '910c57e', 'dfe4e5b1', 'other']
    const rows = serials.map((id) => ({
      id,
      serial: id,
      kind: 'usb',
      platform: 'android',
      name: 'SKR-A0',
      model: 'SKR-A0',
      online: true
    }))
    const blackSharkDevices = { 黑鲨一: serials[0], 黑鲨二: serials[1], 黑鲨三: serials[2] }
    const config = {
      simulators: { android: Object.keys(blackSharkDevices) },
      deviceAliases: { '910c57e': '测试机' }
    }
    const devices = aggregateDevices(rows, config, [], [], {
      android: { physical: blackSharkDevices, emulators: [] },
      ios: { simulators: [] }
    })
    expect(devices.map((d) => [d.key, d.alias || d.name])).toEqual([
      ['usb:11d820e', '黑鲨一'],
      ['usb:910c57e', '测试机'],
      ['usb:dfe4e5b1', '黑鲨三'],
      ['usb:other', 'SKR-A0']
    ])
  })
  it('热键按主窗口原状态选择打开或切换，后台和测试禁用派发', () => {
    expect(deviceConsoleHotkeyMode('darwin', {}, true, true)).toBe('toggle')
    expect(deviceConsoleHotkeyMode('darwin', {}, true, false)).toBe('open')
    expect(deviceConsoleHotkeyMode('darwin', {}, false, false)).toBe('open')
    for (const env of [
      { ORCA_BACKGROUND_LAUNCH: '1' },
      { NODE_ENV: 'test' },
      { VITEST: 'true' },
      { ORCA_E2E_HEADLESS: '1' }
    ]) {
      expect(deviceConsoleHotkeyMode('darwin', env, false, false)).toBeNull()
    }
    expect(deviceConsoleHotkeyMode('win32', {}, true, true)).toBeNull()
  })
  it('在旧配置上保存设备设置并保留未知字段', async () => {
    const root = await tempRoot()
    const file = path.join(root, 'local-config.json')
    await writeFile(
      file,
      JSON.stringify({
        simulators: { ios: ['旧设备'] },
        simulatorPool: { android: ['test-me'] },
        blackSharkDevices: { 旧设备: 'old' },
        extra: { keep: true }
      })
    )
    const d = { kind: 'usb', id: 'abc', platform: 'android', key: 'usb:abc', binding: 'USB-abc' }
    saveDeviceConfig(file, d, { registered: true, alias: '验收机', favorite: true, hue: 250 })
    const loaded = readLocalConfig(file)
    expect(loaded).toMatchObject({
      simulators: { ios: ['旧设备'], android: ['USB-abc'] },
      blackSharkDevices: { 旧设备: 'old' },
      deviceAliases: { 'usb:abc': '验收机' },
      favoriteDevices: ['usb:abc']
    })
    expect(JSON.parse(await readFile(file, 'utf8')).extra).toEqual({ keep: true })
    saveDeviceConfig(file, d, { registered: false })
    expect(readLocalConfig(file)).toMatchObject({
      simulators: { android: [] },
      simulatorColors: { android: {} },
      blackSharkDevices: { 旧设备: 'old' },
      simulatorPool: { android: ['test-me'] }
    })
  })
})
