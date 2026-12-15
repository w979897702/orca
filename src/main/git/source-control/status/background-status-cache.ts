import type { GitStatusResult } from '../../../../shared/git/status/git-status-types'

type Entry = { result?: GitStatusResult; expires: number }
const reads = new Map<string, Entry>()

export function invalidateBackgroundStatus(matches?: (key: string) => boolean) {
  if (!matches) {
    reads.clear()
    return
  }
  for (const key of reads.keys()) {
    if (matches(key)) {
      reads.delete(key)
    }
  }
}

export async function backgroundStatus(key: string, load: () => Promise<GitStatusResult>) {
  const previous = reads.get(key)
  if (previous?.result && previous.expires > performance.now()) {
    return previous.result
  }
  // 条目身份就是写入代次。失效前开始的请求不能覆盖后来的读取。
  const entry: Entry = { expires: 0 }
  reads.set(key, entry)
  while (reads.size > 64) {
    reads.delete(reads.keys().next().value!)
  }
  try {
    const result = await load()
    if (
      result.readError === undefined &&
      result.conflictOperation === 'unknown' &&
      !result.entries.some((e) => e.conflictKind) &&
      reads.get(key) === entry
    ) {
      entry.result = result
      entry.expires = performance.now() + 750
    }
    return result
  } finally {
    if (!entry.result && reads.get(key) === entry) {
      reads.delete(key)
    }
  }
}
