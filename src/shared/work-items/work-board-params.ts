import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { deliveryFields, mobileWorkBoardItem } from './mobile-work-board'

import { maxUiEvidenceImages, isUiEvidencePath } from './workflow-delivery'
import { workflowStageIds, workflowStageStatuses } from './workflow-stages'

const id = lazyZodSchema(() => z.string().min(1))
const version = lazyZodSchema(() => z.number().int().positive())
const group = lazyZodSchema(() => z.string().nullable().optional())
const repos = lazyZodSchema(() =>
  z.array(z.object({ repositoryId: id, baseBranch: id.optional(), branchName: id.optional() }))
)
export const WorkPins = lazyZodSchema(() => z.object({ ids: z.array(z.string()) }))
export const MobileWorkPins = lazyZodSchema(() =>
  z.union([WorkPins, z.object({ mobilePinnedCollapsed: z.boolean() }).strict()])
)
export const WorkUnreadWatch = lazyZodSchema(() => z.object({ after: z.array(id).optional() }))
export const WorkId = lazyZodSchema(() => z.object({ id }))
const resources = lazyZodSchema(() => z.array(z.object({ name: id, url: id })).optional())
export const WorkAutoPilotSet = lazyZodSchema(() => WorkId.extend({ untilStage: id.nullable() }))
export const MyOpenPrsRefresh = lazyZodSchema(() => z.object({ force: z.boolean().optional() }))
export const WorkPrRefresh = lazyZodSchema(() =>
  z.object({ urls: z.array(id).optional(), workId: id.optional() })
)
const evidencePath = lazyZodSchema(() =>
  z.string().refine(isUiEvidencePath, '验收图需要本机绝对路径，不能包含上级目录')
)
export const WorkDeliveryReadImage = lazyZodSchema(() =>
  WorkId.extend({ path: evidencePath, variant: z.enum(['thumb', 'original']).optional() })
)
export const WorkDeliverySet = lazyZodSchema(() =>
  deliveryFields
    .extend({
      id,
      adoptPrUrl: z.url().optional(),
      uiEvidence: z
        .array(z.object({ path: evidencePath, caption: z.string().optional() }))
        .max(maxUiEvidenceImages)
        .optional(),
      risks: z.array(id).optional()
    })
    .refine((p) => Object.keys(p).length > 1, '请指定交付单字段')
)
const workStage = lazyZodSchema(() => z.enum([...new Set(Object.values(workflowStageIds).flat())]))
export const WorkCoordinatorHandoff = lazyZodSchema(() =>
  WorkId.extend({ prompt: z.string().trim().min(1).optional(), stage: workStage.optional() })
)
export const WorkStageSet = lazyZodSchema(() =>
  WorkId.extend({
    stage: id,
    status: z.enum(workflowStageStatuses),
    cwd: id.optional(),
    incrementRunCount: z.boolean().optional(),
    ifStageUpdatedAt: z.string().nullable().optional()
  })
)
export const MobileWorkStageSet = lazyZodSchema(() =>
  WorkStageSet.omit({ cwd: true }).extend({ incrementRunCount: z.literal(false).optional() })
)
export const MobileWorkStageRun = lazyZodSchema(() =>
  z.union([
    WorkId.extend({
      stage: workStage,
      ifStageUpdatedAt: z.string().nullable()
    }),
    WorkId.extend({ action: z.literal('review_docs') }),
    WorkId.extend({ prUrl: z.url(), action: z.enum(['fix_ci', 'address_review']) })
  ])
)
export const WorkVersion = lazyZodSchema(() => z.object({ id, ifVersion: version }))
export const WorkImportDirect = lazyZodSchema(() =>
  z.object({
    items: z.array(z.object({ title: id, directory: id })).min(1),
    status: mobileWorkBoardItem.shape.status.optional()
  })
)
export const WorkCreate = lazyZodSchema(() =>
  z.object({
    title: id,
    directDirectory: z.string().optional(),
    description: z.string().optional(),
    group,
    workflowPreset: mobileWorkBoardItem.shape.workflowPreset,
    deliveryScope: mobileWorkBoardItem.shape.deliveryScope,
    crossReviewMode: mobileWorkBoardItem.shape.crossReviewMode,
    assignee: z.enum(['user', 'agent']).optional(),
    status: mobileWorkBoardItem.shape.status.optional(),
    priority: mobileWorkBoardItem.shape.priority.optional()
  })
)
export const WorkUpdate = lazyZodSchema(() =>
  WorkVersion.extend({
    title: id.optional(),
    description: z.string().optional(),
    groupName: group,
    workflowPreset: mobileWorkBoardItem.shape.workflowPreset,
    deliveryScope: mobileWorkBoardItem.shape.deliveryScope,
    crossReviewMode: mobileWorkBoardItem.shape.crossReviewMode,
    priority: mobileWorkBoardItem.shape.priority.optional(),
    status: mobileWorkBoardItem.shape.status.optional(),
    assignee: z.enum(['user', 'agent']).optional(),
    blockedByIds: z.array(id).optional(),
    confirmedTodoIds: z.array(id).optional()
  })
)
export const WorkMove = lazyZodSchema(() =>
  WorkVersion.extend({
    targetStatus: mobileWorkBoardItem.shape.status,
    targetGroupName: group,
    beforeItemId: id.nullable().optional(),
    confirmedTodoIds: z.array(id).optional()
  })
)
export const WorkGroupMove = lazyZodSchema(() =>
  z.object({
    groupName: group,
    status: mobileWorkBoardItem.shape.status,
    beforeGroupName: group,
    projectedGroupNames: z.array(z.string().nullable()).optional(),
    ifVersion: version
  })
)
export const WorkTodo = lazyZodSchema(() =>
  WorkId.extend({
    action: z.enum(['create', 'update', 'delete', 'complete', 'reopen']),
    requestId: id.optional(),
    title: id.optional(),
    description: z.string().optional(),
    todoId: id.optional(),
    ifRevision: version.optional()
  })
)
export const WorkRepositoryPreview = lazyZodSchema(() =>
  z.object({ groupName: group, workItemId: id.optional(), repositoryIds: z.array(id) })
)
const simulatorBindings = { androidSimulator: group, iosSimulator: group }
export const WorkPrepare = lazyZodSchema(() =>
  WorkVersion.extend({ repositories: repos, resources, ...simulatorBindings })
)
export const WorkContext = lazyZodSchema(() =>
  WorkId.extend({
    view: z.string().optional(),
    length: version.optional(),
    version: version.optional(),
    since: z.number().int().optional(),
    offset: z.number().int().optional(),
    limit: version.optional()
  })
)
export const WorkCoordinator = lazyZodSchema(() =>
  WorkId.extend({ selected: id.optional(), presentation: z.literal('background').optional() })
)
export const WorkSession = lazyZodSchema(() =>
  WorkId.extend({ kind: z.enum(['chat', 'terminal']), sessionId: id, worktreeId: id, title: id })
)
export const WorkLocalRepository = lazyZodSchema(() =>
  z.object({ localPath: id, name: id.optional(), defaultBranch: id.optional() })
)
export const WorkRemoteRepository = lazyZodSchema(() =>
  z.object({ remoteUrl: id, name: id, defaultBranch: id.optional() })
)
export const WorkRepositoryUpdate = lazyZodSchema(() =>
  WorkId.extend({ name: id, defaultBranch: id })
)
export const WorkWorkspaceUpdate = lazyZodSchema(() =>
  WorkId.extend({ name: id.optional(), ...simulatorBindings, resources })
)
export const WorkWorkspaceRepository = lazyZodSchema(() =>
  WorkId.extend({ repositoryId: id, baseBranch: id.optional(), branchName: id.optional() })
)
export const WorkPermanentDelete = lazyZodSchema(() => WorkId.extend({ confirmName: id }))
export const WorkCleanupCancel = lazyZodSchema(() => z.strictObject({ requestId: id }))
export const WorkCleanupPreview = lazyZodSchema(() =>
  z.object({
    requestId: id.optional(),
    workItemId: id.optional(),
    mode: z.enum(['full', 'cache', 'overview', 'usage']).optional(),
    includeIosCaches: z.boolean().optional(),
    includeResiduals: z.boolean().optional(),
    includeOrcaProjects: z.boolean().optional(),
    rootContents: z.boolean().optional()
  })
)
export const WorkCleanupExecute = lazyZodSchema(() =>
  z.object({
    previewId: id,
    mode: z.enum(['full', 'cache', 'shells']).optional(),
    forceWorkspaceIds: z.array(id)
  })
)
export const WorkSimulatorStatus = lazyZodSchema(() =>
  z.object({ id: id.optional(), platform: z.enum(['android', 'ios']).optional() })
)
export const WorkSimulatorControl = lazyZodSchema(() =>
  z.strictObject({ id, platform: z.enum(['android', 'ios']), leaseId: id })
)
export const WorkSimulator = lazyZodSchema(() =>
  WorkId.extend({
    platform: z.enum(['android', 'ios']),
    leaseId: id.optional(),
    owner: id.optional(),
    selector: id.optional(),
    ownerStopped: z.boolean().optional()
  })
)

export const WorkSimulatorSettings = lazyZodSchema(() => {
  const names = z.array(z.string().trim().min(1).max(160))
  // 颜色表的键是用户输入的设备名，保留包括 __proto__ 在内的 JSON 字段。
  const colors = z.custom<Record<string, number>>(
    (value) =>
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.values(value).every((hue) => Number.isInteger(hue) && hue >= 0 && hue <= 360),
    '设备色相必须为 0–360 的整数'
  )
  return z.object({
    simulators: z.strictObject({ android: names, ios: names }),
    simulatorColors: z.strictObject({ android: colors, ios: colors })
  })
})

export const WorkWorkspaceRoot = lazyZodSchema(() =>
  z
    .object({ workspaceRoot: id.optional(), releaseManagementEnabled: z.boolean().optional() })
    .refine((p) => p.workspaceRoot !== undefined || p.releaseManagementEnabled !== undefined)
)
export const WorkWorkspaceOrder = lazyZodSchema(() =>
  WorkId.extend({ beforeWorkspaceId: id.nullable() })
)
export const WorkWorkspaceRetry = lazyZodSchema(() =>
  WorkId.extend({
    repositoryIds: z.array(id).optional(),
    reuseExistingBranches: z.array(id).optional(),
    repairInvalidWorktrees: z.array(id).optional()
  })
)
export const WorkRepositoryBranch = lazyZodSchema(() =>
  WorkId.extend({ repositoryId: id, branchName: id })
)
export const WorkRepositoryBase = lazyZodSchema(() =>
  WorkId.extend({ repositoryId: id, baseBranch: id })
)

export const WorkTodoDraft = lazyZodSchema(() =>
  WorkId.extend({
    action: z.enum(['save', 'remove', 'acknowledge']),
    requestId: id,
    title: id.optional(),
    description: z.string().optional()
  })
)

export type {
  ReleaseCalendarHealth,
  ReleaseCalendarState,
  ReleaseVersionEntry
} from './release-calendar'
export {
  ReleaseCalendarSync,
  DataReviewAck,
  ReleaseActionRun,
  DataReviewRun,
  ReleaseCalendarVersion,
  ReleaseCalendarSaveVersion,
  ReleaseScheduleSync,
  ReleaseScheduleImport
} from './release-params'
export const WorkDeviceTarget = lazyZodSchema(() =>
  z.object({ key: id, transport: z.string().regex(/^\d+$/).optional() })
)
export const WorkDeviceControl = lazyZodSchema(() =>
  WorkDeviceTarget.extend({ action: z.enum(['start', 'stop', 'focus', 'unlock']) })
)
export const WorkDeviceDebug = lazyZodSchema(() =>
  WorkDeviceTarget.extend({ action: z.enum(['resetDid', 'openDebugPanel', 'openNetworkConfig']) })
)
export const WorkDeviceClipboard = lazyZodSchema(() =>
  WorkDeviceTarget.extend({
    direction: z.enum(['toDevice', 'fromDevice']),
    text: z
      .string()
      .max(8 * 1024 * 1024)
      .optional()
  })
)
export const WorkDeviceRelease = lazyZodSchema(() =>
  WorkDeviceTarget.extend({ leaseId: id.optional() })
)
export const WorkDeviceConfig = lazyZodSchema(() =>
  WorkDeviceTarget.extend({
    patch: z
      .object({
        registered: z.boolean().optional(),
        favorite: z.boolean().optional(),
        alias: z.string().max(160).optional(),
        hue: z.number().min(0).max(360).optional(),
        pool: z.boolean().optional(),
        disableVulkan: z.boolean().optional()
      })
      .strict()
  })
)

export { DocWatchLink, DocWatchMute, DocWatchRefresh } from './doc-watch-params'
export { WorkUsageTrack } from './feature-usage-params'
