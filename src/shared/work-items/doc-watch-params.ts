import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
const id = lazyZodSchema(() => z.string().min(1))
export const DocWatchLink = lazyZodSchema(() => z.object({ workId: id, url: z.url() }))
export const DocWatchMute = lazyZodSchema(() => DocWatchLink.extend({ muted: z.boolean() }))
export const DocWatchRefresh = lazyZodSchema(() =>
  z.object({ targets: z.array(id).optional(), force: z.boolean().optional() })
)
