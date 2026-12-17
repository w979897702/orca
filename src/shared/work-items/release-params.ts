import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { reviewWindows } from './data-review'
import { normalizeVersionKey } from './release-calendar'
const id = lazyZodSchema(() => z.string().min(1))
const releaseVersion = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .max(64)
    .refine((value) => normalizeVersionKey(value) !== null, '请输入版本号，例如 215 或 2.1.5')
)
export const ReleaseCalendarSync = lazyZodSchema(() => z.object({ calendarId: id.optional() }))
export const DataReviewAck = lazyZodSchema(() =>
  z.object({ version: releaseVersion, window: z.enum(reviewWindows) })
)
export const ReleaseActionRun = lazyZodSchema(() =>
  z
    .object({
      version: releaseVersion,
      target: z.object({ id, ifStageUpdatedAt: z.string().nullable() }).optional()
    })
    .strict()
)
export const DataReviewRun = lazyZodSchema(() =>
  z.union([
    ReleaseActionRun.extend({ window: z.enum(reviewWindows).optional() }),
    z.object({ workId: id }).strict()
  ])
)
export const ReleaseCalendarVersion = lazyZodSchema(() => z.object({ version: releaseVersion }))
export const ReleaseCalendarSaveVersion = lazyZodSchema(() =>
  ReleaseCalendarVersion.extend({
    qaDate: z.iso.date().optional(),
    freezeDate: z.iso.date().optional(),
    releaseDate: z.iso.date().optional()
  })
)

export const ReleaseScheduleSync = lazyZodSchema(() => z.object({ url: id.optional() }))
export const ReleaseScheduleImport = lazyZodSchema(() =>
  z.object({
    recordIds: z.array(id).min(1).max(600),
    groupStyle: z.enum(['normalized', 'raw']).optional(),
    sourceUrl: id.optional()
  })
)
