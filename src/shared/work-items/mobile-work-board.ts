import { lazyZodSchema } from '../schema/lazy-zod-schema'
import * as z from 'zod'

export const mobileWorkBoardItem = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    identifier: z.string(),
    title: z.string(),
    status: z.enum(['todo', 'in_progress', 'in_review', 'pending', 'done', 'canceled']),
    priority: z.enum(['none', 'low', 'medium', 'high', 'urgent']),
    group: z.string().nullable(),
    workspaceBinding: z.enum(['none', 'exclusive', 'legacy-shared']).optional(),
    hasHistorySessions: z.boolean().optional(),
    waiting: z.boolean().optional(),
    repos: z.array(z.string()),
    coordinator: z
      .object({
        kind: z.enum(['chat', 'terminal']),
        sessionId: z.string().min(1),
        worktreeId: z.string().min(1)
      })
      .optional(),
    modifiedRepos: z.array(z.string()).optional()
  })
)

export const mobileWorkBoardSnapshot = lazyZodSchema(() =>
  z.object({ items: z.array(mobileWorkBoardItem) })
)

export type MobileWorkBoardItem = z.infer<typeof mobileWorkBoardItem>
