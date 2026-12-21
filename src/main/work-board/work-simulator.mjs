import { releaseDeviceLeases } from './device-lease-client.mjs'
import { unlockAndroidPhysicalDevice } from './simulator-pool.mjs'

export function workSimulator({ store, items, workItems, workspaces, isCoordinator }) {
  const { deviceLease } = workspaces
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
    if (action === 'release') {
      const { leases } = await deviceLease.status({ workId, owner, platform })
      const target = leases.find(
        (l) =>
          l.workId === workId &&
          l.owner === owner &&
          l.platform === platform &&
          (!leaseId || l.leaseId === leaseId)
      )
      if (!target) {
        throw new Error('占用记录与当前会话或领取凭据不匹配')
      }
      await deviceLease.release({ leaseId: target.leaseId, owner, platform })
      return { status: 'released' }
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
        ttl: 10800,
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
