import { runWorkBoardCommand } from './work-board-command.mjs'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const exitCodes = {
  1: 'INTERNAL_ERROR',
  2: 'INVALID_ARGUMENT',
  3: 'NO_AVAILABLE_DEVICE',
  4: 'DEVICE_BUSY',
  5: 'DEVICE_NOT_FOUND',
  6: 'LEASE_NOT_FOUND',
  7: 'PERMISSION_DENIED'
}

function executable() {
  if (process.env.DEVICE_LEASE_BIN) {
    return process.env.DEVICE_LEASE_BIN
  }
  for (const candidate of [
    path.join(homedir(), '.local', 'bin', 'device-lease'),
    path.resolve(
      import.meta.dirname,
      path.basename(import.meta.dirname) === 'work-board' ? '../../..' : '../..',
      'tools/device-lease/device-lease'
    )
  ]) {
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) {
        return candidate
      }
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) {
        throw error
      }
    }
  }
  return 'device-lease'
}

function argumentsFor(options) {
  const args = []
  for (const [key, value] of Object.entries(options)) {
    if (value == null || value === false) {
      continue
    }
    const flag = `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
    if (value === true) {
      args.push(flag)
    } else if (String(value).startsWith('-')) {
      args.push(`${flag}=${value}`)
    } else {
      args.push(flag, String(value))
    }
  }
  return [...args, '--json']
}

function asIso(lease) {
  return {
    ...lease,
    createdAt: new Date(lease.createdAt).toISOString(),
    renewedAt: new Date(lease.renewedAt).toISOString(),
    expiresAt: new Date(lease.expiresAt).toISOString()
  }
}

export function createDeviceLeaseClient(store) {
  async function run(command, options = {}) {
    const binary = executable()
    const env = {
      ...process.env,
      DEVICE_LEASE_ORCA_CONFIG:
        process.env.DEVICE_LEASE_ORCA_CONFIG ??
        path.join(path.dirname(store.databasePath), 'local-config.json')
    }
    const args = [...command.split(' '), ...argumentsFor(options)]
    let stdout
    let failure
    try {
      const result = await runWorkBoardCommand(binary, args, {
        env,
        timeout: 15_000,
        maxBuffer: 4 * 1024 * 1024
      })
      stdout = result.stdout
    } catch (error) {
      if (['ENOENT', 'EACCES', 'EPERM', 'ENOEXEC'].includes(error.code)) {
        throw new Error(
          `无法执行 ${binary}，请检查 ~/.local/bin/device-lease 的安装及执行权限或设置 DEVICE_LEASE_BIN`,
          { cause: error }
        )
      }
      failure = error
      stdout = error.stdout
    }
    let response
    try {
      response = JSON.parse(stdout)
    } catch (error) {
      throw Object.assign(
        new Error(`device-lease ${command} 未返回有效 JSON：${failure?.message ?? error.message}`, {
          cause: failure ?? error
        }),
        { code: exitCodes[failure?.code] ?? 'INTERNAL_ERROR' }
      )
    }
    if (failure || response?.ok !== true) {
      const detail = response?.error
      throw Object.assign(
        new Error(detail?.message || failure?.message || `device-lease ${command} 执行失败`, {
          cause: failure
        }),
        {
          code: detail?.code ?? exitCodes[failure?.code] ?? 'INTERNAL_ERROR',
          details: detail?.details
        }
      )
    }
    return response
  }
  return {
    async status(options = {}) {
      const { leases, pruned, warnings } = await run('status', options)
      return { leases: leases.map(asIso), pruned, warnings }
    },
    async acquire(options) {
      const { lease, reused } = await run('acquire', options)
      return { ...asIso(lease), reused }
    },
    async renew(options) {
      return asIso((await run('renew', options)).lease)
    },
    release: (options) => run('release', options),
    reclaim: (options) => run('reclaim', options),
    poolGet: async () => (await run('pool get')).pool,
    poolSetPhysical: (options) => run('pool set-physical', options),
    poolRemovePhysical: (options) => run('pool remove-physical', options),
    poolSetEmulators({ platform, devices }) {
      if (devices.some((name) => name.includes(','))) {
        throw new Error('自动领取池中的设备名称不能包含英文逗号')
      }
      return run('pool set-emulators', { platform, devices: devices.join(',') })
    },
    poolSyncFromOrca: (options = {}) => run('pool sync-from-orca', options)
  }
}

export async function releaseDeviceLeases(client, filter) {
  try {
    await client.release({ ...filter, force: true })
  } catch (error) {
    console.warn('自动释放设备租约失败', filter, error)
  }
}
