import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { WorkId } from './work-board-params'
import { maxResourceNameLength } from './workspace-limits'

export const WorkResourceAdd = lazyZodSchema(() =>
  WorkId.extend({
    name: z
      .string()
      .trim()
      .min(1, '资料名称不能为空')
      .max(maxResourceNameLength)
      .regex(/^[^\r\n]+$/, '资料名称不能换行'),
    url: z
      .string()
      .trim()
      .regex(/^https?:\/\/[^\s]+$/i, '资料链接须为有效的 HTTP 或 HTTPS URL')
      .pipe(z.url({ protocol: /^https?$/, error: '资料链接须为有效的 HTTP 或 HTTPS URL' }))
  })
)

export const WorkResourceUnsubscribe = lazyZodSchema(() => z.object({ subscriptionId: z.uuid() }))
