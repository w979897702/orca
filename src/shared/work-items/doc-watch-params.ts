import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
const id = lazyZodSchema(() => z.string().min(1))
const link = lazyZodSchema(() => z.object({ workId: id, url: z.url() }))
export const DocWatchLink = lazyZodSchema(() =>
  link.extend({
    expectedVersion: z.string().nullish(),
    expectedComments: z.string().nullish(),
    automatic: z.boolean().optional()
  })
)
export const DocWatchMute = lazyZodSchema(() => link.extend({ muted: z.boolean() }))
export const DocWatchRefresh = lazyZodSchema(() =>
  z.object({ targets: z.array(id).optional(), force: z.boolean().optional() })
)
