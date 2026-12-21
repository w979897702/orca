import { aggregateDevices, scanDevices } from './device-inventory.mjs'

export async function configurePool(client, pool, d, patch) {
  const enabled = patch.registered === false ? false : patch.pool
  if (d.kind !== 'usb') {
    if (enabled === undefined || enabled === d.pool) {
      return
    }
    const devices = d.platform === 'ios' ? pool.ios.simulators : pool.android.emulators
    await client.poolSetEmulators({
      platform: d.platform,
      devices: enabled
        ? [...devices, d.name]
        : devices.filter((name) => name !== d.id && name !== d.name)
    })
    return
  }
  const serial = d.id
  if (enabled === false) {
    if (d.pool) {
      await client.poolRemovePhysical({ serial })
    }
    return
  }
  if (!enabled && !(d.pool && patch.alias !== undefined)) {
    return
  }
  const name = (patch.alias ?? d.alias).trim() || d.binding
  const physical = pool.android.physical
  if (Object.hasOwn(physical, name) && physical[name] !== serial) {
    throw new Error('设备池中已有其他真机使用该名称')
  }
  if (physical[name] === serial) {
    return
  }
  // v1 禁止重复 serial，改名时保留原映射以便失败后恢复。
  if (d.pool) {
    await client.poolRemovePhysical({ serial })
  }
  try {
    await client.poolSetPhysical({ name, serial })
  } catch (error) {
    if (d.pool) {
      await client.poolSetPhysical({ name: d.name, serial })
    }
    throw error
  }
}

export async function removeUnregisteredDevices(client, config, simulators) {
  const removed = {}
  for (const platform of ['android', 'ios']) {
    removed[platform] = new Set(
      config.simulators[platform].filter((name) => !simulators[platform].includes(name))
    )
  }
  if (removed.android.size || removed.ios.size) {
    const pool = await client.poolGet()
    const rows = removed.ios.size && pool.ios.simulators.length ? (await scanDevices()).rows : []
    const devices = aggregateDevices(rows, config, [], [], pool)
    for (const d of devices) {
      if (d.kind === 'usb' && d.pool && removed.android.has(d.binding)) {
        await client.poolRemovePhysical({ serial: d.id })
      }
    }
    for (const platform of ['android', 'ios']) {
      const names = platform === 'ios' ? pool.ios.simulators : pool.android.emulators
      const targets = devices.filter(
        (d) => d.kind !== 'usb' && d.platform === platform && removed[platform].has(d.binding)
      )
      const keep = names.filter(
        (name) =>
          !removed[platform].has(name) && !targets.some((d) => d.id === name || d.name === name)
      )
      if (keep.length !== names.length) {
        await client.poolSetEmulators({ platform, devices: keep })
      }
    }
  }
}
