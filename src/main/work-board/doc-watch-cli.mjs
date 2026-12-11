import os from 'node:os'
import path from 'node:path'
import { resolveExecutableCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution.ts'
import { runWorkBoardCommand } from './work-board-command.mjs'

export async function resolveWatchCli(name) {
  const unix = process.platform === 'darwin' || process.platform === 'linux'
  const env = unix
    ? {
        ...process.env,
        PATH: [
          process.env.PATH,
          path.join(os.homedir(), '.local', 'bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin'
        ]
          .filter(Boolean)
          .join(path.delimiter)
      }
    : process.env
  const program = await resolveExecutableCommandAsync(name, {
    pathEnv: env.PATH,
    installDirAllowed: () => false
  })
  if (!program) {
    throw new Error(`未找到可执行的 ${name}`)
  }
  // npm 安装的 CLI 使用 /usr/bin/env node，子进程也需要补齐后的 PATH。
  return (args) =>
    runWorkBoardCommand(program, args, { env, timeout: 30000, maxBuffer: 8 * 1024 * 1024 })
}

export async function watchJson(run, args) {
  const { stdout } = await run(args)
  const result = JSON.parse(stdout)
  if (result.ok === false || (result.code != null && result.code !== 0)) {
    throw new Error(result.error?.message || result.msg || String(result.error || result.code))
  }
  return result.data ?? result
}
