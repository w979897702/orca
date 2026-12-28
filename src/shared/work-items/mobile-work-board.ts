import { myOpenPrsSnapshot } from './my-open-prs'
import { deliveryScopes } from './delivery-scope'
import { docWatchSnapshot } from './doc-watch'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import * as z from 'zod'
import { crossReviewModes, workflowPresets } from './workflow-preset'
import { workflowStageStatuses, type WorkflowStages } from './workflow-stages'
import { deliveryReviewStatuses, type WorkDeliverySummary } from './workflow-delivery'

export const MobileWorkTodoChange = lazyZodSchema(() => {
  const id = z.string().min(1)
  return z.union([
    z.object({ id, action: z.literal('create'), requestId: id, title: id }),
    z.object({
      id,
      action: z.enum(['complete', 'reopen']),
      todoId: id,
      ifRevision: z.number().int().positive()
    })
  ])
})
export const mobileWorkTodos = lazyZodSchema(() =>
  z.object({
    todos: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        description: z.string(),
        completedAt: z.string().nullish(),
        revision: z.number()
      })
    ),
    pendingCreations: z.array(z.object({ requestId: z.string(), title: z.string() }))
  })
)
export type MobileWorkTodos = z.infer<typeof mobileWorkTodos>
export function pendingTodoIds({ todos, pendingCreations }: MobileWorkTodos) {
  return [
    ...todos.filter((todo) => !todo.completedAt).map((todo) => `${todo.id}:${todo.revision}`),
    ...pendingCreations.map((draft) => `draft:${draft.requestId}`)
  ]
}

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

export const deliveryFields = lazyZodSchema(
  () =>
    z.object({
      prUrls: z.array(z.url({ protocol: /^https?$/ })).optional(),
      reviewStatus: z.enum(deliveryReviewStatuses).optional(),
      reviewSummary: z.string().optional(),
      uiSummary: z.string().optional(),
      trackingSummary: z.string().optional(),
      risks: z.array(z.string()).optional()
    }) satisfies z.ZodType<WorkDeliverySummary>
)

const workStatus = lazyZodSchema(() =>
  z.enum(['todo', 'in_progress', 'in_review', 'pending', 'done', 'canceled'])
)

export const mobileLinkedSession = lazyZodSchema(() =>
  z.object({
    kind: z.enum(['chat', 'terminal']),
    sessionId: z.string().min(1),
    worktreeId: z.string().min(1),
    title: z.string().optional(),
    agent: z.string().optional(),
    updatedAt: z.string().optional(),
    createdAt: z.string().optional(),
    waiting: z.boolean().optional(),
    running: z.boolean().optional()
  })
)

export const mobileWorkBoardItem = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    identifier: z.string(),
    title: z.string(),
    status: workStatus,
    primaryWorktreeId: z.string().min(1).optional(),
    summaryOnly: z.boolean().optional(),
    historySortAt: z.string().optional(),
    updatedAt: z.string().optional(),
    createdAt: z.string().optional(),
    originalStatus: workStatus.optional(),
    priority: z.enum(['none', 'low', 'medium', 'high', 'urgent']),
    group: z.string().nullable(),
    workspaceId: z.string().min(1).nullish(),
    workspaceBinding: z.enum(['none', 'exclusive', 'legacy-shared']).optional(),
    hasHistorySessions: z.boolean().optional(),
    version: z.number().int().positive().optional(),
    workflowPreset: z.enum(workflowPresets).optional(),
    deliveryScope: z.enum(deliveryScopes).optional(),
    crossReviewMode: z.enum(crossReviewModes).optional(),
    workflowStages: mobileWorkflowStages.optional(),
    autoPilotUntil: z.string().nullish(),
    prDiscovery: z
      .object({
        urls: z.array(z.string()),
        candidates: z.array(z.string()),
        error: z.string().optional()
      })
      .optional(),
    deliverySummary: deliveryFields.extend({ updatedAt: z.string().optional() }).nullish(),
    liveSummary: z.string().nullish(),
    directDirectory: z.boolean().optional(),
    running: z.boolean().optional(),
    hasPendingQuestions: z.boolean().optional(),
    waiting: z.boolean().optional(),
    waitingPrompts: z
      .array(
        z.object({
          worktreeId: z.string().min(1),
          kind: z.enum(['chat', 'terminal']),
          sessionId: z.string().min(1),
          paneKey: z.string().min(1),
          state: z.enum(['waiting', 'blocked']),
          title: z.string().optional(),
          summary: z.string().optional(),
          toolName: z.string().optional(),
          updatedAt: z.string().optional()
        })
      )
      .optional(),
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
    sessions: z
      .array(
        mobileLinkedSession.omit({ createdAt: true }).extend({
          isCoordinator: z.boolean(),
          waiting: z.boolean()
        })
      )
      .optional(),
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

export const mobileStageWorkItem = lazyZodSchema(() =>
  mobileWorkBoardItem
    .pick({
      id: true,
      identifier: true,
      title: true,
      status: true,
      deliveryScope: true,
      deliverySummary: true
    })
    .extend({
      repos: mobileWorkBoardItem.shape.repos.optional(),
      workflowPreset: mobileWorkBoardItem.shape.workflowPreset.unwrap(),
      workflowStages: mobileWorkflowStages,
      orcaCoordinator: z.string().nullable()
    })
)

export const mobileWorkBoardReviewResult = lazyZodSchema(() =>
  z.object({
    workId: z.string().min(1),
    session: mobileWorkBoardItem.shape.coordinator.unwrap()
  })
)

export const workUnreadTarget = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    workspaceBinding: mobileWorkBoardItem.shape.workspaceBinding,
    orcaWorktreeIds: z.array(z.string()).optional(),
    orcaSessions: z.array(mobileWorkBoardItem.shape.coordinator.unwrap()).optional()
  })
)

const dispatchRecord = lazyZodSchema(() =>
  z.object({ workId: z.string(), dispatchedAt: z.string() })
)
export const mobileWorkBoardSnapshot = lazyZodSchema(() =>
  z.object({
    releaseManagementEnabled: z.boolean().optional(),
    sourceHealth: z
      .record(
        z.string(),
        z.object({
          status: z.enum(['unconfigured', 'ready', 'error']),
          lastSuccessAt: z.string().optional(),
          lastAttemptedAt: z.string().optional(),
          lastError: z.string().optional()
        })
      )
      .optional(),
    unreadScopeVersion: z.number().optional(),
    mobilePinnedCollapsed: z.boolean().optional(),
    dataReviewDispatches: z
      .record(
        z.string(),
        z.object({
          t1: dispatchRecord.optional(),
          t3: dispatchRecord.optional(),
          t7: dispatchRecord.optional()
        })
      )
      .optional(),
    dataReviewAcks: z
      .record(
        z.string(),
        z.object({
          t1: z.string().optional(),
          t3: z.string().optional(),
          t7: z.string().optional()
        })
      )
      .optional(),
    pinnedWorkIds: z.array(z.string()).optional(),
    items: z.array(mobileWorkBoardItem),
    calendar: z
      .object({
        calendarName: z.string().optional(),
        lastSyncedAt: z.string().optional(),
        versions: z.array(
          z.object({
            version: z.string(),
            label: z.string(),
            source: z.enum(['manual', 'feishu', 'merged']),
            qaDate: z.string().optional(),
            freezeDate: z.string().optional(),
            releaseDate: z.string().optional()
          })
        ),
        events: z
          .array(
            z.object({
              id: z.string(),
              title: z.string(),
              startDate: z.string(),
              endDate: z.string(),
              version: z.string().optional(),
              milestone: z.enum(['qa', 'freeze', 'release']).optional(),
              source: z.enum(['manual', 'feishu'])
            })
          )
          .default([])
      })
      .optional(),
    docWatch: docWatchSnapshot.optional(),
    myOpenPrs: myOpenPrsSnapshot.optional(),
    prStatuses: z
      .record(
        z.string(),
        z.object({
          url: z.string(),
          title: z.string().optional(),
          state: z.enum(['OPEN', 'MERGED', 'CLOSED']),
          ciState: z.enum(['passing', 'failing', 'pending', 'none']),
          failedChecks: z.array(z.string()),
          reviewState: z.enum(['approved', 'changes_requested', 'commented', 'pending']),
          commentCount: z.number(),
          needsAttention: z.boolean(),
          fetchedAt: z.string().optional(),
          lastAttemptedAt: z.string().optional(),
          lastError: z.string().optional(),
          error: z.string().optional()
        })
      )
      .optional(),
    scheduleUnreadCount: z.number().int().nonnegative().optional(),
    scheduleChanges: z
      .array(
        z.object({
          key: z.string(),
          title: z.string(),
          workItemId: z.string().optional(),
          version: z.string().optional()
        })
      )
      .optional()
  })
)

export type MobileWorkBoardSnapshot = z.infer<typeof mobileWorkBoardSnapshot>
export type MobileWorkBoardItem = z.infer<typeof mobileWorkBoardItem>
export { MobileWorkUsageTrack } from './feature-usage-params'

export const BoardRead = lazyZodSchema(() =>
  z.object({
    mode: z.literal('summary').optional(),
    refresh: z.boolean().optional(),
    target: z.string().optional(),
    historyLimit: z.number().int().nonnegative().optional(),
    version: z.string().nullable().optional(),
    search: z.boolean().optional()
  })
)
export const MobileBoardRead = lazyZodSchema(() => BoardRead.optional())
export const DesktopBoardRead = lazyZodSchema(() =>
  BoardRead.extend({ palette: z.boolean().optional() }).nullish()
)
export type BoardPage = z.infer<typeof BoardRead>
