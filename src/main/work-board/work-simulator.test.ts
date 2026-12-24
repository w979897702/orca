import { EventEmitter } from 'node:events'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { androidSdkPaths } from './simulator-pool.mjs'
import { workSimulator } from './work-simulator.mjs'

type Command = { program: string; args: string[]; timeoutMs?: number }
const { run, spawn } = vi.hoisted(() => ({
  run: vi.fn<(command: Command) => string>(),
  spawn: vi.fn()
}))
vi.mock('@orca/process-host', () => ({
  runProcess: async (command: Command) => ({ code: 0, stdoutBytes: Buffer.from(run(command)) }),
  spawnProcess: spawn
}))

afterEach(() => {
  vi.resetAllMocks()
})

function qemuProcess(id: string) {
  const binary = path.join(
    androidSdkPaths().sdk,
    'emulator/qemu/darwin-aarch64/qemu-system-aarch64'
  )
  return `1234 ${binary} -avd ${id} -no-window`
}

function fixture(kind = 'emulator') {
  const platform = kind === 'simulator' ? 'ios' : 'android'
  const input = { id: 'WORK-1', platform, leaseId: 'lease-1' }
  const lease = {
    workId: input.id,
    owner: 'worker',
    platform,
    leaseId: input.leaseId,
    expiresAt: '2099-01-01T00:00:00.000Z',
    kind,
    selector: kind === 'usb' ? 'phone' : kind === 'simulator' ? 'udid-1' : 'Pixel',
    runtimeSerial: kind === 'emulator' ? null : kind === 'usb' ? 'phone' : 'udid-1'
  }
  const leases = [lease]
  const renew = vi.fn(async () => Object.assign(lease, { runtimeSerial: 'emulator-5556' }))
  const simulator = workSimulator({
    workItems: { getItem: (id: string) => ({ item: { identifier: id } }) },
    workspaces: {
      config: { androidDisableVulkanAvds: ['Pixel'] },
      deviceLease: { status: async () => ({ leases }), renew }
    },
    store: {},
    items: {},
    isCoordinator: () => false
  })
  const start = () => simulator('start', input, lease.owner)
  const stop = () => simulator('stop', input, lease.owner)
  return { simulator, input, lease, leases, renew, start, stop }
}

it.each(['start', 'stop'])(
  '%s 在探测设备前拦截不属于本会话、本 Work 和本轮的租约',
  async (action) => {
    const { simulator, input, lease, leases } = fixture()
    await expect(simulator(action, input, undefined)).rejects.toThrow('会话身份')
    await expect(simulator(action, input, 'other')).rejects.toThrow('租约')
    for (const mismatch of [
      { id: 'WORK-2' },
      { platform: 'ios' },
      { leaseId: 'lease-2' },
      { leaseId: undefined }
    ]) {
      await expect(simulator(action, { ...input, ...mismatch }, lease.owner)).rejects.toThrow(
        '租约'
      )
    }
    lease.expiresAt = new Date(0).toISOString()
    await expect(simulator(action, input, lease.owner)).rejects.toThrow('过期')
    leases.pop()
    await expect(simulator(action, input, lease.owner)).rejects.toThrow('租约')
    expect(run).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()
  }
)

it('真机只允许查询当前 USB 连接，离线报错，禁止关机', async () => {
  const { start, stop } = fixture('usb')
  await expect(stop()).rejects.toThrow('物理真机不支持 stop')
  expect(run).not.toHaveBeenCalled()
  run.mockReturnValueOnce('List of devices attached\nphone device usb:1 transport_id:4')
  await expect(start()).resolves.toMatchObject({
    changed: false,
    online: true,
    runtimeSerial: 'phone'
  })
  run.mockReturnValueOnce('List of devices attached\nphone offline usb:1 transport_id:4')
  await expect(start()).rejects.toThrow('USB')
  expect(run.mock.calls.map(([c]) => c.args)).toEqual([
    ['devices', '-l'],
    ['devices', '-l']
  ])
})

it.runIf(process.platform === 'darwin')(
  'iOS 只在状态变化时启停，等待就绪且不激活桌面窗口',
  async () => {
    const { start, stop } = fixture('simulator')
    let state = 'Shutdown'
    const actions: string[] = []
    run.mockImplementation(({ program, args, timeoutMs }) => {
      expect(program).toBe('/usr/bin/xcrun')
      expect(args[0]).toBe('simctl')
      if (args[1] === 'list') {
        return JSON.stringify({ devices: { 'test.iOS-18': [{ udid: 'udid-1', state }] } })
      }
      actions.push(args.join(' '))
      if (args[1] === 'bootstatus') {
        expect(timeoutMs).toBe(120_000)
        state = 'Booted'
      } else {
        state = args[1] === 'boot' ? 'Booting' : 'Shutdown'
      }
      return ''
    })
    await expect(start()).resolves.toMatchObject({ changed: true, runtimeSerial: 'udid-1' })
    await expect(start()).resolves.toMatchObject({ changed: false, online: true })
    await expect(stop()).resolves.toMatchObject({ changed: true, online: false })
    await expect(stop()).resolves.toMatchObject({ changed: false })
    expect(actions).toEqual([
      'simctl boot udid-1',
      'simctl bootstatus udid-1',
      'simctl shutdown udid-1'
    ])
    expect(spawn).not.toHaveBeenCalled()
  }
)

function androidFixture(neighbors: string[]) {
  const device = fixture()
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
  let online = false
  const kills: string[] = []
  spawn.mockImplementation(() => {
    queueMicrotask(() => {
      online = true
      child.emit('spawn')
    })
    return child
  })
  run.mockImplementation(({ program, args }) => {
    if (program === '/bin/ps') {
      return qemuProcess('Other')
    }
    switch (args.join(' ')) {
      case '-list-avds':
        return 'Pixel'
      case 'devices -l':
        return [
          'List of devices attached',
          ...neighbors,
          online ? 'emulator-5556 device transport_id:2' : ''
        ].join('\n')
      case '-s emulator-5554 emu avd name':
        return 'Other\nOK'
      case '-s emulator-5558 emu avd name':
        throw new Error('ADB 连接已断开')
      case '-s emulator-5556 emu avd name':
        return 'Pixel\nOK'
      case '-s emulator-5556 emu kill':
        kills.push(path.basename(program))
        online = false
        child.emit('close')
        return 'OK'
      default:
        throw new Error(`不允许执行 ${program} ${args.join(' ')}`)
    }
  })
  return { ...device, child, kills }
}

it('并发启动同一 AVD 只脱离启动一次，按名称同步串口，只关闭本轮实例', async () => {
  const { start, stop, renew, lease, child, kills } = androidFixture([
    'emulator-5554 device transport_id:1'
  ])
  const results = await Promise.all([start(), start()])
  expect(results.map((r) => r.changed).sort()).toEqual([false, true])
  expect(results.map((r) => r.runtimeSerial)).toEqual(['emulator-5556', 'emulator-5556'])
  expect(renew).toHaveBeenCalledWith({
    platform: 'android',
    selector: 'Pixel',
    owner: 'worker',
    ttl: 10800
  })
  await expect(start()).resolves.toMatchObject({ changed: false, runtimeSerial: 'emulator-5556' })
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(spawn).toHaveBeenCalledWith({
    program: expect.stringMatching(/[\\/]emulator(?:\.exe)?$/),
    args: ['-avd', 'Pixel', '-no-window', '-no-snapshot-load', '-feature', '-Vulkan'],
    detached: true,
    stdio: 'ignore'
  })
  expect(child.unref).toHaveBeenCalledOnce()
  lease.runtimeSerial = 'emulator-5554'
  await expect(stop()).resolves.toMatchObject({ changed: true, online: false })
  await expect(stop()).resolves.toMatchObject({ changed: false, online: false })
  expect(kills).toEqual([process.platform === 'win32' ? 'adb.exe' : 'adb'])
})

it.runIf(process.platform === 'darwin')(
  '其他 AVD 离线或读名称失败时，仍能启动、复用和幂等关闭目标 AVD',
  async () => {
    const { start, stop, kills } = androidFixture([
      'emulator-5554 offline transport_id:1',
      'emulator-5558 device transport_id:3'
    ])
    await expect(start()).resolves.toMatchObject({ changed: true, runtimeSerial: 'emulator-5556' })
    await expect(start()).resolves.toMatchObject({ changed: false, runtimeSerial: 'emulator-5556' })
    await expect(stop()).resolves.toMatchObject({ changed: true, online: false })
    await expect(stop()).resolves.toMatchObject({ changed: false, online: false })
    expect(spawn).toHaveBeenCalledOnce()
    expect(kills).toEqual(['adb'])
  }
)

it.runIf(process.platform === 'darwin')('ADB 断开后，stop 等目标 QEMU 退出再返回', async () => {
  const { stop } = fixture()
  const processes = [qemuProcess('Pixel'), qemuProcess('Other')]
  run
    .mockImplementation(({ program, args }) => {
      if (program === '/bin/ps') {
        return processes.shift() ?? ''
      }
      switch (args.join(' ')) {
        case 'devices -l':
          return 'List of devices attached'
        case '-s emulator-5556 emu avd name':
          return 'Pixel\nOK'
        case '-s emulator-5556 emu kill':
          return 'OK'
        default:
          throw new Error(`不允许执行 ${program} ${args.join(' ')}`)
      }
    })
    .mockReturnValueOnce('List of devices attached\nemulator-5556 device transport_id:2')
  await expect(stop()).resolves.toMatchObject({ changed: true, online: false })
  expect(processes).toEqual([])
})

it('设备探测期间租约失效，禁止继续关机', async () => {
  const { stop, leases } = fixture()
  run
    .mockReturnValueOnce('List of devices attached\nemulator-5554 device transport_id:1')
    .mockImplementationOnce(() => {
      leases.pop()
      return 'Pixel\nOK'
    })
  await expect(stop()).rejects.toThrow('租约')
  expect(run).toHaveBeenCalledTimes(2)
})

it('关机前发现端口已被其他 AVD 复用，拒绝向新实例发送命令', async () => {
  const { stop } = fixture()
  run
    .mockReturnValueOnce('List of devices attached\nemulator-5554 device transport_id:1')
    .mockReturnValueOnce('Pixel\nOK')
    .mockReturnValueOnce('Other\nOK')
  await expect(stop()).rejects.toThrow('连接已变化')
  expect(run.mock.calls.flatMap(([c]) => c.args)).not.toContain('kill')
})

it('模拟器正在接入 ADB 时只等待原实例，不按未开机处理', async () => {
  const { start } = fixture()
  run.mockReturnValueOnce('List of devices attached\nemulator-5556 offline transport_id:1')
  if (process.platform === 'darwin') {
    run.mockReturnValueOnce(qemuProcess('Pixel'))
  }
  run
    .mockReturnValueOnce('List of devices attached\nemulator-5556 device transport_id:1')
    .mockReturnValueOnce('Pixel\nOK')
  await expect(start()).resolves.toMatchObject({ changed: false, runtimeSerial: 'emulator-5556' })
  expect(spawn).not.toHaveBeenCalled()
})
