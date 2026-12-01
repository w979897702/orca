import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const LOOPBACK_RESOURCE_CHUNK_BYTES = 384 * 1024
export const MAX_LOOPBACK_RESOURCE_BYTES = 256 * 1024 * 1024

export const FetchLoopbackResource = lazyZodSchema(() =>
  z.object({
    url: z.string().min(1),
    ifNoneMatch: z.string().optional(),
    offset: z.number().int().nonnegative().default(0),
    length: z
      .number()
      .int()
      .min(1)
      .max(LOOPBACK_RESOURCE_CHUNK_BYTES)
      .default(LOOPBACK_RESOURCE_CHUNK_BYTES)
  })
)

export const LoopbackResourceReply = lazyZodSchema(() => {
  const headers = z.object({
    status: z.number().int(),
    etag: z.string().optional(),
    responseUrl: z.string().optional(),
    contentType: z.string().optional(),
    contentRange: z.string().optional(),
    contentLength: z.number().int().nonnegative().optional()
  })
  return z.union([
    headers.extend({
      status: z.union([z.literal(200), z.literal(206)]),
      totalSize: z.number().int().min(0).max(MAX_LOOPBACK_RESOURCE_BYTES).nullable(),
      bytesRead: z.number().int().min(0).max(LOOPBACK_RESOURCE_CHUNK_BYTES),
      contentBase64: z.string().max(4 * Math.ceil(LOOPBACK_RESOURCE_CHUNK_BYTES / 3)),
      eof: z.boolean()
    }),
    headers.refine(({ status }) => status !== 200 && status !== 206)
  ])
})
