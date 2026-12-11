import path from 'node:path'
import { access } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { spawnProcess } from '@orca/process-host'
import { ipcMain } from 'electron'
import { getTrustedUIRendererWindow } from '../ipc/ui'
import { safelyRevealWindow } from '../window/activation/focus-existing-window'
import {
  simulatorWindowEnabled,
  simulatorWindowState,
  deviceConsoleHotkeyMode
} from './simulator-window-state'
import { callWorkBoardWorker } from './work-board-worker-client'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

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
  let readyRenderer: number | undefined
  let pendingOpen = false
  const onConsoleReady = (event: Electron.IpcMainEvent, ready: boolean) => {
    const window = getTrustedUIRendererWindow()
    if (window?.webContents !== event.sender) {
      return
    }
    readyRenderer = ready ? event.sender.id : undefined
    if (ready && pendingOpen) {
      pendingOpen = false
      event.sender.send('ui:deviceConsoleHotkey', 'open')
    }
  }
  ipcMain.on('ui:deviceConsoleReady', onConsoleReady)
  const finish = () => {
    if (closed) {
      return
    }
    closed = true
    ipcMain.removeListener('ui:deviceConsoleReady', onConsoleReady)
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
      message.type === 'hotkey' &&
      'action' in message &&
      message.action === 'toggleDeviceConsole'
    ) {
      const window = getTrustedUIRendererWindow()
      const mode = deviceConsoleHotkeyMode(
        process.platform,
        process.env,
        window?.isVisible() ?? false,
        window?.isFocused() ?? false
      )
      if (!mode) {
        return
      }
      void callWorkBoardWorker(runtime, userData, 'usage.track', [
        { featureId: 'console', source: 'hotkey' }
      ]).catch(() => {})
      if (!window) {
        pendingOpen = true
        const { showMainWindowFromTray } =
          await import('../startup/main-window/main-window-actions')
        showMainWindowFromTray()
        return
      }
      if (mode === 'open') {
        safelyRevealWindow(window)
      }
      if (readyRenderer !== window.webContents.id || window.webContents.isLoadingMainFrame()) {
        pendingOpen = true
        window.webContents.send('ui:deviceConsoleCheckReady')
        return
      }
      window.webContents.send('ui:deviceConsoleHotkey', mode)
    }
  }
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    void receive(line).catch((error) => console.warn('[simulator-window]', error))
  })
  return () => {
    finish()
    lines.close()
    child.stdin.end()
    child.kill()
  }
}
