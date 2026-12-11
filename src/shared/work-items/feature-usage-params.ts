import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { FEATURE_USAGE_CATALOG, usageSources } from './feature-usage-catalog'
export const WorkUsageTrack = lazyZodSchema(() =>
  z.object({
    featureId: z.enum(FEATURE_USAGE_CATALOG.map((f) => f.id)),
    source: z.enum(usageSources),
    count: z.number().int().positive().optional()
  })
)
export const MobileWorkUsageTrack = lazyZodSchema(() =>
  WorkUsageTrack.extend({ source: z.literal('mobile').optional() })
)
