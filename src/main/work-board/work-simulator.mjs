import { setTimeout as delay } from 'node:timers/promises'
import { releaseDeviceLeases } from './device-lease-client.mjs'
import { androidConnections, avdName, avds, iosDevices } from './device-inventory.mjs'
import { avdRunning, controlSimulator } from './simulator-console.mjs'
import { unlockAndroidPhysicalDevice } from './simulator-pool.mjs'

const workLeaseTtl = 3 * 60 * 60

async function connectedAvd(id) {
  const devices = (await androidConnections()).filter((d) => d.emulator)
  const online = devices.filter((d) => d.state === 'device')
  const names = await Promise.allSettled(online.map((d) => avdName(d.serial)))
  const found = online.filter((_, i) => names[i].status === 'fulfilled' && names[i].value === id)
  if (found.length > 1) {
    throw new Error(`多个连接报告相同的 AVD：${id}`)
  }
  // macOS 由 avdRunning 按目标进程判断，其他平台遇到身份未知的实例时避免重复启动。
  if (
    process.platform !== 'darwin' &&
    !found.length &&
    (online.length < devices.length || names.some((name) => name.status === 'rejected'))
  ) {
    return { pending: true }
  }
  return found[0]
}

async function waitForAvd(id) {
  const deadline = performance.now() + 120_000
  while (performance.now() < deadline) {
    const device = await connectedAvd(id)
    if (device?.serial) {
      return device.serial
    }
    await delay(1000)
  }
  throw new Error(`等待 AVD ${id} 连接 ADB 超时，请核对设备状态`)
}

async function stopAvd(device, checkLease) {
  await checkLease()
  if ((await avdName(device.serial)) !== device.id) {
    throw new Error('模拟器连接已变化，请重试')
  }
  await controlSimulator(device, 'stop')
  // ADB 断开后 QEMU 可能仍在保存 QuickBoot 快照，等它退出再允许重新启动。
  const deadline = performance.now() + 30_000
  while (performance.now() < deadline) {
    const connections = await androidConnections()
    const connected = connections.some(
      (d) => d.serial === device.serial && d.transport === device.transport
    )
    if (!connected && !(await avdRunning(device.id))) {
      return
    }
    await delay(500)
  }
  throw new Error(`等待 AVD ${device.id} 退出超时，请核对设备状态`)
}

async function controlLease(action, lease, workspaces, checkLease) {
  const { platform, selector, kind, leaseId, owner } = lease
  const start = action === 'start'
  const result = (changed, runtimeSerial) => ({
    status: start ? 'started' : 'stopped',
    platform,
    kind,
    selector,
    leaseId,
    changed,
    online: start,
    runtimeSerial
  })
  if (platform === 'android' && kind === 'usb') {
    if (!start) {
      throw new Error('物理真机不支持 stop')
    }
    const connected = (await androidConnections()).some(
      (d) => !d.emulator && d.serial === selector && d.state === 'device'
    )
    if (!connected) {
      throw new Error('物理真机离线，请检查 USB 连接')
    }
    return result(false, selector)
  }
  if (platform === 'ios' && kind === 'simulator') {
    const device = (await iosDevices()).find((d) => d.id === selector)
    if (!device) {
      throw new Error('本机未找到租约对应的 iOS 模拟器')
    }
    if (start ? device.online : device.state === 'Shutdown') {
      return result(false, start ? selector : null)
    }
    await checkLease()
    await controlSimulator(device, action, { background: true })
    if (start) {
      await checkLease()
    }
    return result(!start || device.state !== 'Booting', start ? selector : null)
  }
  if (platform !== 'android' || kind !== 'emulator') {
    throw new Error('租约设备类型与平台不匹配')
  }

  const current = await connectedAvd(selector)
  const device = { kind: 'avd', id: selector, online: !!current?.serial, ...current }
  if (!start) {
    if (!device.online) {
      if (current?.pending || (await avdRunning(selector))) {
        throw new Error('模拟器尚未连接 ADB，请稍后再试')
      }
      return result(false, null)
    }
    await stopAvd(device, checkLease)
    return result(true, null)
  }
  let changed = false
  if (!current && !(await avdRunning(selector))) {
    if (!(await avds()).some((d) => d.id === selector)) {
      throw new Error(`本机未找到 AVD：${selector}`)
    }
    device.disableVulkan = workspaces.config.androidDisableVulkanAvds?.includes(selector)
    await checkLease()
    changed = await controlSimulator(device, 'start', { background: true })
  }
  const serial = current?.serial ?? (await waitForAvd(selector))
  const active = await checkLease()
  if (active.runtimeSerial !== serial) {
    // device-lease 仅按 selector 续租时会重新探测运行串口。
    const renewed = await workspaces.deviceLease.renew({
      platform,
      selector,
      owner,
      ttl: workLeaseTtl
    })
    if (renewed.leaseId !== leaseId || renewed.runtimeSerial !== serial) {
      throw new Error('租约或模拟器连接已变化，请重新核对')
    }
  }
  return result(changed, serial)
}

export function workSimulator({ store, items, workItems, workspaces, isCoordinator }) {
  const { deviceLease } = workspaces
  const controls = new Map()
  return async function simulator(action, input, owner) {
    const { platform, leaseId } = input
    if (action === 'status') {
      const workId = input.id ? workItems.getItem(input.id).item.identifier : undefined
      return deviceLease.status({ workId, platform })
    }
    if (!owner) {
      throw new Error('需要调用会话身份 ORCA_AGENT_SESSION_ID')
    }
    const { item } = workItems.getItem(input.id)
    const workId = item.identifier
    if (action === 'start' || action === 'stop' || action === 'release') {
      if (action !== 'release' && !leaseId) {
        throw new Error('需要本轮设备租约凭据')
      }
      async function checkLease() {
        const { leases } = await deviceLease.status({ workId, owner, platform })
        const lease = leases.find(
          (l) =>
            l.workId === workId &&
            l.owner === owner &&
            l.platform === platform &&
            (!leaseId || l.leaseId === leaseId)
        )
        if (!lease) {
          throw new Error('设备租约不存在、已过期或与当前会话、Work、平台或领取凭据不匹配')
        }
        if (action !== 'release' && !(new Date(lease.expiresAt).getTime() > Date.now())) {
          throw new Error('设备租约已过期，请重新领取')
        }
        return lease
      }
      const lease = await checkLease()
      if (action === 'release') {
        await deviceLease.release({ leaseId: lease.leaseId, owner, platform })
        return { status: 'released' }
      }
      const pending = controls.get(leaseId)
      if (pending) {
        if (pending.action !== action) {
          throw new Error('模拟器正在启停，请稍后重试')
        }
        return { ...(await pending.result), changed: false }
      }
      const result = controlLease(action, lease, workspaces, checkLease)
      controls.set(leaseId, { action, result })
      try {
        return await result
      } finally {
        controls.delete(leaseId)
      }
    }
    if (action === 'reclaim') {
      if (input.ownerStopped !== true) {
        throw new Error('主控须先核实原执行会话已停止')
      }
      if (
        ![input.owner, input.selector, leaseId].every(
          (value) => typeof value === 'string' && value.length
        )
      ) {
        throw new Error('需要原会话、设备标识和租约凭据')
      }
      const { leases } = await deviceLease.status({ workId, platform })
      const coordinatorCaller = await isCoordinator(item, owner)
      if (
        !coordinatorCaller ||
        !leases.some(
          (l) =>
            l.workId === workId &&
            l.owner === input.owner &&
            l.platform === platform &&
            l.selector === input.selector &&
            l.leaseId === leaseId
        )
      ) {
        throw new Error('当前 Work 的主控绑定或目标租约不匹配，请重新核对')
      }
      await deviceLease.release({ leaseId, force: true })
      return { status: 'released' }
    }
    if (action !== 'acquire') {
      throw new Error('未知的设备租约操作')
    }
    const workspace = item.workspaceId && workspaces.getWorkspace(item.workspaceId)
    if (
      !workspace?.workspaceAvailable ||
      workspace.status !== 'ready' ||
      workspace.archivedAt ||
      item.workspaceBinding !== 'exclusive' ||
      ['done', 'canceled'].includes(item.status)
    ) {
      throw new Error('需要未结束 Work 的就绪专属环境')
    }
    const preference = store.simulatorPreference(workspace, platform)
    const bindings = workspaces.config.usbDeviceBindings
    const preferSelector =
      platform === 'android' && preference
        ? bindings && Object.hasOwn(bindings, preference)
          ? bindings[preference]
          : preference.replace(/^USB-/, '')
        : preference
    let lease
    try {
      lease = await deviceLease.acquire({
        platform,
        source: 'orca-work',
        owner,
        workId,
        workspaceId: workspace.id,
        label: workId,
        ttl: workLeaseTtl,
        preferSelector
      })
    } catch (error) {
      if (error.code === 'NO_AVAILABLE_DEVICE') {
        return { status: 'waiting', reason: '暂无可领取的专用模拟器' }
      }
      throw error
    }
    // 领取期间 Work 可能已结束或归档，按本次凭据清理，避免误释放后续租约。
    const current = items.itemRow(item.id)
    if (
      !current ||
      current.workspace_id !== workspace.id ||
      ['done', 'canceled'].includes(current.status) ||
      store.getWorkspace(workspace.id)?.status !== 'ready'
    ) {
      await releaseDeviceLeases(deviceLease, { leaseId: lease.leaseId })
      throw new Error('工作项或专属环境已变化，请重新核对')
    }
    if (platform === 'android' && lease.kind === 'usb') {
      try {
        const pool = await deviceLease.poolGet()
        await unlockAndroidPhysicalDevice(lease.selector, pool.android.physical)
      } catch (error) {
        console.warn('已领取设备，未能核验设备池并解锁', error)
      }
    }
    return { status: 'acquired', ...lease }
  }
}
