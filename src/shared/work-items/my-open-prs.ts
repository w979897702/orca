import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { parseGitHubPrUrl } from './pr-status'

export const myOpenPrsSnapshot = lazyZodSchema(() =>
  z.object({
    issueCount: z.number().int().nonnegative(),
    fetchedAt: z.iso.datetime().optional(),
    lastAttemptedAt: z.iso.datetime().optional(),
    retryAt: z.number().optional(),
    error: z.enum(['auth', 'limit', 'timeout', 'unavailable']).optional(),
    items: z.array(
      z.object({
        url: z.string().refine((value) => !!parseGitHubPrUrl(value)),
        number: z.number().int().positive(),
        title: z.string(),
        repository: z.string(),
        headRefName: z.string(),
        baseRefName: z.string(),
        isDraft: z.boolean(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
        reviewDecision: z.string().nullish(),
        ciState: z.enum(['passing', 'pending', 'failing', 'none']),
        commentCount: z.number().int().nonnegative(),
        work: z
          .object({
            workId: z.string(),
            identifier: z.string(),
            title: z.string(),
            groupName: z.string().nullable(),
            archived: z.boolean(),
            worktreeId: z.string().nullable()
          })
          .optional()
      })
    )
  })
)
export type MyOpenPrs = z.infer<typeof myOpenPrsSnapshot>
export type MyOpenPr = MyOpenPrs['items'][number]
export type PrFilter = 'all' | 'attention' | 'ready' | 'draft'

export function matchesPrFilter(pr: MyOpenPr, filter: PrFilter) {
  const attention = pr.ciState === 'failing' || pr.reviewDecision === 'CHANGES_REQUESTED'
  switch (filter) {
    case 'all':
      return true
    case 'draft':
      return pr.isDraft
    case 'attention':
      return attention
    case 'ready':
      return (
        !pr.isDraft && !attention && (pr.ciState === 'passing' || pr.reviewDecision === 'APPROVED')
      )
  }
}
