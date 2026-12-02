import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import path from 'node:path'

export function writeAtomically(filePath, content, mode = undefined) {
  const existing = existsSync(filePath) ? readFileSync(filePath, 'utf8') : null
  if (existing === content) {
    return
  }
  const temporaryPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.codex-control-center-${process.pid}-${randomUUID()}.tmp`
  )
  try {
    writeFileSync(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode })
    renameSync(temporaryPath, filePath)
  } finally {
    if (existsSync(temporaryPath)) {
      unlinkSync(temporaryPath)
    }
  }
}
