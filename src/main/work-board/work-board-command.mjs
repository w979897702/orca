import { runProcess } from '@orca/process-host'
export async function runWorkBoardCommand(program, args, { cwd, timeout, maxBuffer } = {}) {
  const result = await runProcess({
    program,
    args,
    cwd,
    timeoutMs: timeout,
    maxOutputBytes: maxBuffer,
    killOnOutputLimit: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    throw Object.assign(new Error(result.stderr || `命令执行失败：${program}`), result)
  }
  return result
}
