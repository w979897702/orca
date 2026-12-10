import path from 'node:path'
import { access } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { spawnProcess } from '@orca/process-host'
import { clipboard } from 'electron'
import { simulatorWindowEnabled, simulatorWindowState } from './simulator-window-state'
import { callWorkBoardWorker } from './work-board-worker-client'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { simulatorClipboardApk } from './simulator-window-resources'

export async function startSimulatorWindowHost(
  runtime: OrcaRuntimeService,
  packaged: boolean,
  root: string
) {
  if (!simulatorWindowEnabled(process.platform, process.env)) {
    return () => {}
  }
  const userData = getCanonicalUserDataPath()
  const bundle = 'Orca Simulator Switcher.app'
  const relative = path.join(bundle, 'Contents/MacOS/orca-simulator-switcher')
  let executable = path.join(process.resourcesPath, relative)
  if (!packaged) {
    try {
      await access(executable)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
      executable = path.join(root, 'native/simulator-window-macos/.build/release', relative)
    }
  }
  const directory = path.dirname(
    process.env.ORCA_WORK_BOARD_DATABASE_PATH || path.join(userData, 'work-board/control-center.db')
  )
  const child = spawnProcess({
    program: executable,
    args: [path.join(directory, 'simulator-window-frames.json')],
    stdio: 'pipe'
  })
  const pending = new Map<string, (focused: boolean) => void>()
  let closed = false
  let refreshing = false
  const write = (message: object) => {
    if (!closed && child.stdin.writable) {
      child.stdin.write(`${JSON.stringify(message)}\n`)
    }
  }
  const finish = () => {
    if (closed) {
      return
    }
    closed = true
    simulatorWindowState.focus = undefined
    simulatorWindowState.warning = '设备切窗辅助程序未运行，使用基础窗口唤起'
    for (const done of pending.values()) {
      done(false)
    }
  }
  child.stdin.on('error', finish)
  child.on('error', finish)
  child.once('close', finish)
  child.stderr.on('data', (data) => console.warn('[simulator-window]', String(data).trim()))
  const call = (operation: string, ...args: unknown[]) =>
    callWorkBoardWorker(runtime, userData, operation, args)
  simulatorWindowState.focus = (key, devices) =>
    new Promise((resolve) => {
      const id = randomUUID()
      const done = (value: boolean) => {
        clearTimeout(timer)
        pending.delete(id)
        resolve(value)
      }
      const timer = setTimeout(() => done(false), 2500)
      pending.set(id, done)
      write({ type: 'focus', key, devices, id })
    })
  async function receive(line: string) {
    const message: unknown = JSON.parse(line)
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return
    }
    if (message.type === 'refresh' && !refreshing) {
      refreshing = true
      try {
        const inventory = await call('devices.list')
        if (inventory && typeof inventory === 'object' && 'devices' in inventory) {
          write({ type: 'snapshot', devices: inventory.devices })
        }
      } finally {
        refreshing = false
      }
    }
    if (message.type === 'status' && 'message' in message && typeof message.message === 'string') {
      simulatorWindowState.warning = message.message
    }
    if (
      message.type === 'focusResult' &&
      'id' in message &&
      typeof message.id === 'string' &&
      'focused' in message
    ) {
      pending.get(message.id)?.(message.focused === 'yes')
    }
    if (
      message.type !== 'action' ||
      !('key' in message) ||
      typeof message.key !== 'string' ||
      !('action' in message)
    ) {
      return
    }
    const target = {
      key: message.key,
      transport:
        'transport' in message && typeof message.transport === 'string'
          ? message.transport
          : undefined
    }
    const action = message.action
    if (action === 'focus') {
      await call('devices.control', { ...target, action })
      return
    }
    if (action === 'uid' || action === 'did') {
      const result = await call('devices.identity', target)
      const value =
        result && typeof result === 'object'
          ? action === 'uid' && 'uid' in result
            ? result.uid
            : action === 'did' && 'did' in result
              ? result.did
              : null
          : null
      if (typeof value !== 'string' || !value) {
        throw new Error('没有可复制的设备身份')
      }
      await clipboard.writeText(value)
    } else if (action === 'toDevice' || action === 'fromDevice') {
      const text = action === 'toDevice' ? await clipboard.readText() : undefined
      const result = await call(
        'devices.clipboard',
        { ...target, direction: action, text },
        simulatorClipboardApk()
      )
      if (action === 'fromDevice') {
        if (typeof result !== 'string' || !result) {
          throw new Error('设备剪贴板没有文本')
        }
        await clipboard.writeText(result)
      }
    } else {
      return
    }
    write({ type: 'notice', message: '已完成' })
  }
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    void receive(line).catch((error) => write({ type: 'notice', message: String(error) }))
  })
  return () => {
    finish()
    lines.close()
    child.stdin.end()
    child.kill()
  }
}
