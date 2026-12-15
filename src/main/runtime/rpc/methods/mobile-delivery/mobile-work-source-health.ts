import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { mobileWorkBoardSnapshot } from '../../../../../shared/work-items/mobile-work-board'
export type SourceHealth = NonNullable<z.infer<typeof mobileWorkBoardSnapshot>['sourceHealth']>
const syncState = lazyZodSchema(() =>
  z.object({
    lastSyncedAt: z.string().optional(),
    lastAttemptedAt: z.string().optional(),
    health: z.object({ status: z.string(), message: z.string().optional() }).optional()
  })
)

export function syncHealth(value: unknown): SourceHealth[string] {
  const { lastSyncedAt, lastAttemptedAt, health } = syncState.parse(value)
  return {
    status:
      health?.status === 'unconfigured'
        ? 'unconfigured'
        : !health || health.status === 'ready'
          ? 'ready'
          : 'error',
    lastSuccessAt: lastSyncedAt,
    lastAttemptedAt,
    lastError: health?.message
  }
}

export function batchHealth(rows: SourceHealth[string][]): SourceHealth[string] {
  const failed = rows.find((r) => r.status === 'error')
  return {
    status: failed ? 'error' : rows.length ? 'ready' : 'unconfigured',
    lastError: failed?.lastError,
    lastSuccessAt: (failed ? [failed] : rows)
      .flatMap((r) => r.lastSuccessAt ?? [])
      .sort()
      .at(-1),
    lastAttemptedAt: rows
      .flatMap((r) => r.lastAttemptedAt ?? [])
      .sort()
      .at(-1)
  }
}
