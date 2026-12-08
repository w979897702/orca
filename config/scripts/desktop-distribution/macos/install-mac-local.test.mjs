import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createInstallPlist } from './install-mac-local.mjs'

const candidate = '0123456789abcdef0123456789abcdef01234567'
const previous = 'fedcba9876543210fedcba9876543210fedcba98'
const directory = '/private/tmp/Orca 安装 & 恢复'

it('候选与已安装 CDHash 相同时跳过安装任务', () => {
  expect(createInstallPlist(candidate, candidate, directory)).toBeNull()
})

it('同一构建使用固定 Label，一次性运行时传入候选和旧包的 CDHash', () => {
  expect(createInstallPlist(candidate, previous, directory)).toEqual({
    Label: 'local.orca.install.0123456789abcdef0123456789abcdef01234567',
    RunAtLoad: true,
    KeepAlive: false,
    ProgramArguments: [
      process.execPath,
      join(directory, 'install.mjs'),
      '--replace',
      candidate,
      previous
    ],
    StandardOutPath: join(directory, 'install.log'),
    StandardErrorPath: join(directory, 'install.log')
  })
})
