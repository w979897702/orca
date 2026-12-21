import { isUnavailableEmptyCalendar } from '../../../../../shared/work-items/release-calendar'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { mobileWorkBoardSnapshot } from '../../../../../shared/work-items/mobile-work-board'
export type SourceHealth = NonNullable<z.infer<typeof mobileWorkBoardSnapshot>['sourceHealth']>
const syncState = lazyZodSchema(() =>
  z.object({
    calendarId: z.string().optional(),
    versions: z.array(z.unknown()).optional(),
    lastSyncedAt: z.string().optional(),
    lastAttemptedAt: z.string().optional(),
    health: z.object({ status: z.string(), message: z.string().optional() }).optional()
  })
)

export function calendarSyncState(value: unknown) {
  const state = syncState.parse(value)
  const skipAutoSync = isUnavailableEmptyCalendar(state)
  const health: SourceHealth[string] = skipAutoSync
    ? { status: 'unconfigured', lastAttemptedAt: state.lastAttemptedAt }
    : sourceHealth(state)
  return { health, skipAutoSync }
}

export function syncHealth(value: unknown): SourceHealth[string] {
  return sourceHealth(syncState.parse(value))
}

function sourceHealth({
  lastSyncedAt,
  lastAttemptedAt,
  health
}: z.infer<typeof syncState>): SourceHealth[string] {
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
