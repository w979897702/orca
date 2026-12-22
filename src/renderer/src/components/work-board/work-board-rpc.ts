import type { RepositoryBase } from '../../../../shared/work-items/repository-base'
import type { DeliveryScope } from '../../../../shared/work-items/delivery-scope'
import type { FeatureUsageStore } from '../../../../shared/work-items/feature-usage'
import type { UsageFeatureId } from '../../../../shared/work-items/feature-usage-catalog'
import type { DocWatchSnapshot } from '../../../../shared/work-items/doc-watch'
import type { DeviceIdentity, DeviceInventory } from '../../../../shared/work-items/device-console'
import type {
  DataReviewAcks,
  DataReviewDispatches
} from '../../../../shared/work-items/data-review'
import type {
  ReleaseScheduleState,
  ScheduleImportResult
} from '../../../../shared/work-items/release-schedule'
import type { MyOpenPrs } from '../../../../shared/work-items/my-open-prs'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import type { ReleaseCalendarState } from '../../../../shared/work-items/release-calendar'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type {
  RpcMethodName,
  RpcParams
} from '../../../../shared/rpc-contract/rpc-params-catalog.generated'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import type {
  BoardPage,
  MobileWorkBoardItem
} from '../../../../shared/work-items/mobile-work-board'
import type { WorkflowPreset, CrossReviewMode } from '../../../../shared/work-items/workflow-preset'

import type { WorkDeliverySummary } from '../../../../shared/work-items/workflow-delivery'
import type { WorkflowStages, WorkflowStageId } from '../../../../shared/work-items/workflow-stages'

export type Item = Pick<
  MobileWorkBoardItem,
  | 'id'
  | 'identifier'
  | 'updatedAt'
  | 'createdAt'
  | 'historySortAt'
  | 'title'
  | 'priority'
  | 'status'
  | 'waiting'
  | 'waitingPrompts'
  | 'prDiscovery'
> & {
  summaryOnly?: boolean
  repos?: string[]
  docWatch?: DocWatchSnapshot
  description: string
  groupName: string | null
  assignee: 'agent' | 'user'
  deliveryScope?: DeliveryScope
  workflowPreset: WorkflowPreset
  workflowStages: WorkflowStages
  autoPilotUntil: WorkflowStageId | null
  deliverySummary: WorkDeliverySummary | null
  directDirectory?: boolean
  liveSummary?: string
  crossReviewMode: CrossReviewMode
  version: number
  workspaceId: string | null
  contextSyncWarning?: string
  workspaceBinding: string
  orcaCoordinator?: string
  orcaWorktreeIds?: string[]
  orcaSessions?: WorkBoardSession[]
  todoTotal: number
  todoCount: number
  display?: {
    runningCount?: number
    pendingQuestionThreadIds?: string[]
    status: MobileWorkBoardItem['status']
  }
  workspaceGitStatus?: {
    repositories?: {
      repositoryId: string
      name?: string
      checkedAt?: string | null
      error?: string | null
      hasChanges: boolean | null
    }[]
  }
}
export type Repository = {
  id: string
  name: string
  remoteUrl: string
  sourceType: 'local' | 'managed'
  sourcePath: string
  defaultBranch: string
}
export type Workspace = {
  repositoryBases?: { repositoryId: string; baseBranch: string }[]
  baseResolutions?: RepositoryBase[]
  id: string
  name: string
  workspaceAvailable?: boolean
  workspacePath: string
  branchName: string
  status: string
  agentsError?: string | null
  resources: { name: string; url: string }[]
  archivedAt: string | null
  androidSimulator: string | null
  iosSimulator: string | null
  repositories: {
    repositoryId: string
    name: string
    baseBranch: string
    worktreePath?: string | null
    branchName: string | null
    status: string
  }[]
}
export type Todo = {
  id: string
  title: string
  description: string
  revision: number
  completedAt: string | null
}
export type Choice = { key: string; title: string; agent: string }
export type Preview = {
  rootContents?: boolean
  previewId: string
  orcaWarning?: string
  entries: {
    workspaceId: string | null
    dirtyRepositories?: string[]
    iosCaches?: { bytes: number | null; path: string; reason?: string }[]
    residuals?: { worktreePath: string }[]
    rootEntries?: string[]
    orcaProject?: { displayName: string; id: string }
    workItemId: string
    identifier: string
    title: string
    workspacePath: string | null
    status: string
    reason: string
  }[]
}
export type Job = {
  id: string
  status: string
  completedCount: number
  totalCount: number
  error: string | null
  result: {
    cleanedCount: number
    failedCount: number
    results: { identifier: string; status: 'cleaned' | 'skipped' | 'failed'; message: string }[]
  } | null
}
export type ImportableWorkspace = {
  worktreeId: string
  path: string
  title: string
  kind: 'git' | 'folder'
  pinned: boolean
  sessionCount: number
}
type BoardResults = {
  'usage.get': FeatureUsageStore
  'usage.reset': FeatureUsageStore
  orcaWorkspaces: ImportableWorkspace[]
  importDirect: Item[]
  'docWatch.get': DocWatchSnapshot
  'docWatch.ack': { acked: boolean; stale: boolean; snapshot: DocWatchSnapshot }
  'docWatch.setMuted': DocWatchSnapshot
  'docWatch.refresh': DocWatchSnapshot
  'myOpenPrs.get': MyOpenPrs
  'myOpenPrs.refresh': MyOpenPrs
  'pr.get': WorkPrStatuses
  'pr.refresh': WorkPrStatuses
  'schedule.ackDiff': ReleaseScheduleState
  'schedule.get': ReleaseScheduleState
  'schedule.sync': ReleaseScheduleState
  'schedule.import': ScheduleImportResult
  'calendar.get': ReleaseCalendarState
  'calendar.sync': ReleaseCalendarState
  'calendar.saveVersion': ReleaseCalendarState
  'calendar.deleteVersion': ReleaseCalendarState

  'devices.list': DeviceInventory
  'devices.identity': DeviceIdentity
  'devices.clipboard': string
  create: Item
  update: Item
  'autoPilot.set': Item
  'delivery.readImage': { dataUrl: string; mimeType: string; bytes: number }
  'delivery.set': Item
  'stage.set': Item & { stageInstruction?: string }
  get: { item: Item; workspace: Workspace | null; sessionAgents: Choice[] }
  'pins.set': { pinnedWorkIds: string[] }
  list: {
    spaces: Workspace[]
    settings: BoardResults['settings']
    repos: Repository[]
    sources: {
      myOpenPrs?: { value?: MyOpenPrs; error?: string }
      pr: { value?: WorkPrStatuses; error?: string }
      docWatch: { value?: DocWatchSnapshot; error?: string }
    }
    dataReviewDispatches?: DataReviewDispatches
    dataReviewAcks: DataReviewAcks
    pinnedWorkIds: string[]
    items: Item[]
    groupOrders: Record<Item['status'], { names: (string | null)[]; version: number }>
  }
  'workspace.list': { active: Workspace[]; archived: Workspace[] }
  'repositories.list': Repository[]
  'workspace.update': Workspace
  'workspace.repository.preview': RepositoryBase[]
  'workspace.repository.add': Workspace
  'workspace.prepare': { workspace: Workspace }
  'settings.update': BoardResults['settings']
  settings: {
    releaseManagementEnabled?: boolean
    homeDirectory: string
    simulatorColors?: Record<'android' | 'ios', Record<string, number>>
    simulators: { android: string[]; ios: string[] }
  }
  'todos.list': { todos: Todo[]; pendingCreations: { requestId: string }[] }
  coordinatorChoices: Choice[]
  runDataReview: { workId: string; session: WorkBoardSession }
  runFactAudit: { workId: string; session: WorkBoardSession }
  'release.runPreReviewRegression': { workId: string; session: WorkBoardSession }
  openCoordinator: { key: string; session?: WorkBoardSession }
  'cleanup.preview': Preview
  'cleanup.execute': { job: Job }
  'cleanup.job': { job: Job | null }
}
type Suffix<T> = T extends `workBoard.${infer S}` ? S : never
type Method = Suffix<RpcMethodName>
export function boardRpc<M extends Method>(
  method: M,
  ...args: RpcParams<`workBoard.${M}`> extends void ? [] : [params: RpcParams<`workBoard.${M}`>]
) {
  return callRuntimeRpc<M extends keyof BoardResults ? BoardResults[M] : unknown>(
    { kind: 'local' },
    `workBoard.${method}`,
    args[0]
  )
}

export const boardSettingsChanged = 'work-board-settings-changed'

export async function loadBoard(page: BoardPage, directory: boolean) {
  const [result, managed] = await Promise.all([
    boardRpc('list', { ...page, mode: 'summary' }),
    directory ? boardRpc('workspace.list') : undefined
  ])
  const { spaces, repos, settings, sources, ...snapshot } = result
  const sourceErrors = [sources.pr.error, sources.docWatch.error].filter(Boolean)
  const prs = sources.pr.value ?? {}
  const docWatch = sources.docWatch.value ?? { entries: [] }
  const byWork = Map.groupBy(docWatch.entries, (e) => e.workId)
  const items = snapshot.items.map((item) =>
    item.summaryOnly
      ? item
      : {
          ...item,
          docWatch: { entries: byWork.get(item.id) ?? [] }
        }
  )
  return {
    sourceError: sourceErrors.join(' · '),
    snapshot: { ...snapshot, items },
    spaces: managed ? [...managed.active, ...managed.archived] : spaces,
    repos,
    settings,
    prs,
    myOpenPrs: sources.myOpenPrs?.value,
    myOpenPrsError: sources.myOpenPrs?.error,
    docWatch
  }
}

export function trackBoardUsage(
  featureId: UsageFeatureId,
  source: 'desktop' | 'hotkey' = 'desktop'
) {
  void boardRpc('usage.track', { featureId, source }).catch(() => {})
}

export function withBoardUsage<A extends unknown[], R>(
  id: UsageFeatureId,
  action: (...args: A) => R
) {
  return (...args: A) => {
    trackBoardUsage(id)
    return action(...args)
  }
}
