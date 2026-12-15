import type { OrcaQueryStoreBackend } from '../device-store/query-storage'

// 启动时批量读取首屏，每个键仅消费一次预读值。
export function primedBackend(backend: OrcaQueryStoreBackend) {
  const primed = new Map<string, string | null>()
  return {
    async prime(keys: readonly string[]): Promise<void> {
      if (keys.length === 0) {
        return
      }
      const read = await backend.read(keys)
      if (read.status === 'ok') {
        keys.forEach((key, at) => primed.set(key, read.values[at] ?? null))
      }
    },
    backend: {
      hostId: backend.hostId,
      read: async (keys: readonly string[]) => {
        const [key] = keys
        if (keys.length === 1 && key !== undefined && primed.has(key)) {
          const value = primed.get(key) ?? null
          primed.delete(key)
          return { status: 'ok' as const, values: [value] }
        }
        return backend.read(keys)
      },
      write: (ops: readonly { readonly key: string; readonly value: string | null }[]) => {
        for (const op of ops) {
          primed.delete(op.key)
        }
        return backend.write(ops)
      }
    } satisfies OrcaQueryStoreBackend
  }
}
