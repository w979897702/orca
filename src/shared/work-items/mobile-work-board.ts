import { lazyZodSchema } from '../schema/lazy-zod-schema'
import * as z from 'zod'
import { crossReviewModes, workflowPresets } from './workflow-preset'
import { workflowStageStatuses, type WorkflowStages } from './workflow-stages'
import { deliveryReviewStatuses, type WorkDeliverySummary } from './workflow-delivery'

export const mobileWorkflowStages = lazyZodSchema(
  () =>
    z.record(
      z.string(),
      z.object({
        status: z.enum(workflowStageStatuses),
        updatedAt: z.string().optional(),
        runCount: z.number().int().nonnegative().optional()
      })
    ) satisfies z.ZodType<WorkflowStages>
)

const deliverySummary = lazyZodSchema(
  () =>
    z.object({
      prUrls: z.array(z.url({ protocol: /^https?$/ })).optional(),
      reviewStatus: z.enum(deliveryReviewStatuses).optional(),
      reviewSummary: z.string().optional(),
      uiSummary: z.string().optional(),
      trackingSummary: z.string().optional(),
      risks: z.array(z.string()).optional(),
      updatedAt: z.string().optional()
    }) satisfies z.ZodType<WorkDeliverySummary>
)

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
    version: z.number().int().positive().optional(),
    workflowPreset: z.enum(workflowPresets).optional(),
    crossReviewMode: z.enum(crossReviewModes).optional(),
    workflowStages: mobileWorkflowStages.optional(),
    autoPilotUntil: z.string().nullish(),
    deliverySummary: deliverySummary.nullish(),
    liveSummary: z.string().nullish(),
    waiting: z.boolean().optional(),
    todoCount: z.number().int().nonnegative().optional(),
    stageContext: z
      .object({
        description: z.string(),
        resources: z.array(z.object({ name: z.string(), url: z.url({ protocol: /^https?$/ }) })),
        androidSimulator: z.string().nullable(),
        iosSimulator: z.string().nullable(),
        archived: z.boolean()
      })
      .optional(),
    cleanRepos: z.array(z.string()).optional(),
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
