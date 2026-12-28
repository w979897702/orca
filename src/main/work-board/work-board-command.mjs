import { runProcess } from '@orca/process-host'
export async function runWorkBoardCommand(
  program,
  args,
  { cwd, env, timeout, maxBuffer, signal } = {}
) {
  signal?.throwIfAborted()
  const result = await runProcess({
    signal,
    ...(signal && {
      detached: process.platform !== 'win32',
      terminationBarrier: process.platform === 'win32' ? true : 'wait-for-posix-group'
    }),
    program,
    args,
    cwd,
    env,
    timeoutMs: timeout,
    maxOutputBytes: maxBuffer,
    killOnOutputLimit: true
  })
  signal?.throwIfAborted()
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    throw Object.assign(new Error(result.stderr || `命令执行失败：${program}`), result)
  }
  return result
}
