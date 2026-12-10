import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { command } from './device-inventory.mjs'
import { androidSdkPaths } from './simulator-pool.mjs'
import { parseIdentityJson } from './paramia-identity.mjs'

const app = 'com.butterflylink.paradoor'
const helper = 'local.simulatorswitcher.clipboard'
export const adbFor = (device) => {
  if (!device.online || !device.transport) {
    throw new Error('设备未连接，请刷新')
  }
  return (args, input, timeout) =>
    command(androidSdkPaths().adb, ['-t', device.transport, ...args], input, timeout)
}
const requests = {
  capabilities: { command: 'capabilities' },
  identity: { command: 'user.get' },
  resetDid: { command: 'device.reset-did' },
  openDebugPanel: { command: 'open', target: 'home' },
  openNetworkConfig: { command: 'open', target: 'network' }
}
async function callProvider(adb, action) {
  const pid = (await adb(['shell', 'pidof', app])).toString().trim()
  if (!/^\d+(?:\s+\d+)*$/.test(pid)) {
    throw new Error('请先打开 Paradoor 内部包')
  }
  const input = `content call --uri content://${app}.agent-devtools --method execute --arg '${JSON.stringify(requests[action])}'\n`
  const data = (await adb(['shell', '-T'], input, 90000)).toString().trim()
  const match = /^Result: Bundle\[\{json=(\{[\s\S]*\})\}\]$/.exec(data)
  if (!match) {
    throw new Error('未收到调试结果，请刷新设备身份')
  }
  const result = parseIdentityJson(match[1])
  if (result.schemaVersion !== 1 || result.applicationId !== app) {
    throw new Error('调试响应与目标 App 不匹配')
  }
  if (!result.ok) {
    throw new Error(`App 未完成请求：${result.error?.code ?? 'unknown'}`)
  }
  return result.result
}
export async function androidDebug(device, action) {
  const adb = adbFor(device)
  if (action !== 'identity') {
    return callProvider(adb, action)
  }
  const capabilities = await callProvider(adb, 'capabilities')
  const identity = capabilities.commands.includes('user.get')
    ? await callProvider(adb, 'identity')
    : {}
  return { uid: identity.uid ?? null, did: identity.did ?? null, capabilities }
}
export async function androidClipboard(device, direction, text, apk) {
  const adb = adbFor(device)
  if (!apk) {
    throw new Error('没有找到随包分发的 clipboard.apk')
  }
  const packages = (await adb(['shell', 'pm', 'list', 'packages', helper]))
    .toString()
    .trim()
    .split(/\r?\n/)
  const installed = packages.includes(`package:${helper}`)
    ? (await adb(['shell', 'pm', 'path', helper])).toString().trim().slice(8)
    : ''
  const sha = createHash('sha256')
    .update(await readFile(apk))
    .digest('hex')
  if (
    !/^\/[A-Za-z0-9_./=+~-]+$/.test(installed) ||
    !(await adb(['shell', 'sha256sum', installed])).toString().startsWith(`${sha} `)
  ) {
    await adb(['install', '-r', '-t', apk], undefined, 90000)
  }
  const request = randomUUID().replaceAll('-', '')
  const prefix = `cache/${request}`
  const privateCommand = (cmd, input) => adb(['shell', '-T', `run-as ${helper} ${cmd}`], input)
  await privateCommand('mkdir -p cache')
  try {
    if (direction === 'toDevice') {
      await privateCommand(`sh -c 'cat > ${prefix}.in'`, text)
    }
    const started = await adb([
      'shell',
      'am',
      'start',
      '-n',
      `${helper}/.ClipboardActivity`,
      '--es',
      'direction',
      direction === 'toDevice' ? 'push' : 'pull',
      '--es',
      'request',
      request
    ])
    if (/Error/i.test(started.toString())) {
      throw new Error('无法启动剪贴板辅助应用')
    }
    for (let i = 0; i < 60; i++) {
      const bytes = await privateCommand(
        `sh -c 'if test -f ${prefix}.out; then cat ${prefix}.out; fi'`
      )
      if (bytes.length) {
        if (bytes[0] !== 1) {
          throw new Error(bytes.subarray(1).toString())
        }
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(1))
      }
      await delay(150)
    }
    throw new Error('剪贴板同步超时，请解锁设备后重试')
  } finally {
    await privateCommand(`rm -f ${prefix}.in ${prefix}.part ${prefix}.out`)
  }
}
