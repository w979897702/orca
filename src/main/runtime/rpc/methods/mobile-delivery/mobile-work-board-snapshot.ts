import {
  calendarSyncState,
  syncHealth,
  batchHealth,
  type SourceHealth
} from './mobile-work-source-health'
import { projectSessions } from './mobile-work-sessions'
import { workPrUrls, parseGitHubPrUrl } from '../../../../../shared/work-items/pr-status'
import { isDeepStrictEqual } from 'node:util'
import type { WorkUnreadTarget } from '../../../../../shared/work-items/work-board-session'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  type BoardPage,
  mobileWorkBoardItem,
  mobileLinkedSession,
  mobileWorkBoardSnapshot,
  workUnreadTarget
} from '../../../../../shared/work-items/mobile-work-board'
import type { RpcContext } from '../../core'
import { workBoardCall } from '../work-board/host-work-board'
import * as z from 'zod'
const displayedBoard = lazyZodSchema(() =>
  z.object({
    sources: z
      .record(z.string(), z.object({ value: z.unknown().optional(), error: z.string().optional() }))
      .optional(),
    releaseManagementEnabled: mobileWorkBoardSnapshot.shape.releaseManagementEnabled,
    mobilePinnedCollapsed: mobileWorkBoardSnapshot.shape.mobilePinnedCollapsed,
    dataReviewDispatches: mobileWorkBoardSnapshot.shape.dataReviewDispatches,
    dataReviewAcks: mobileWorkBoardSnapshot.shape.dataReviewAcks,
    pinnedWorkIds: mobileWorkBoardSnapshot.shape.pinnedWorkIds,
    items: z.array(
      mobileWorkBoardItem
        .omit({
          group: true,
          repos: true,
          modifiedRepos: true,
          cleanRepos: true,
          sessions: true,
          coordinator: true
        })
        .extend({
          orcaWorktreeIds: workUnreadTarget.shape.orcaWorktreeIds,
          orcaCoordinator: z.string().nullish(),
          orcaSessions: z.array(mobileLinkedSession).nullish(),
          groupName: mobileWorkBoardItem.shape.group,
          workspaceGitStatus: z
            .object({
              repositories: z
                .array(
                  z.object({
                    name: z.string(),
                    hasChanges: z.boolean().nullable(),
                    error: z.string().nullish()
                  })
                )
                .optional()
            })
            .optional(),
          display: z
            .object({
              status: mobileWorkBoardItem.shape.status,
              runningCount: z.number().optional(),
              pendingQuestionThreadIds: z.array(z.string()).optional()
            })
            .optional()
        })
    )
  })
)

// 使用主机最近一次任务快照中的会话绑定来计算未读。
export const unreadScopes = new WeakMap<
  RpcContext['runtime'],
  { targets: WorkUnreadTarget[]; version: number }
>()

const attempts = new WeakMap<RpcContext['runtime'], Map<string, number>>()
export async function readBoard(params: BoardPage | undefined, context: RpcContext) {
  const sourceHealth: SourceHealth = {}

  const board = displayedBoard.parse(
    params?.mode
      ? await workBoardCall(context, 'snapshot', { ...params, mobile: true })
      : await workBoardCall(context, 'list', { includeStageContext: true })
  )
  const { sources, releaseManagementEnabled = true } = board
  async function source<T>(name: string, parse: (v: unknown) => T) {
    if (!releaseManagementEnabled && (name === 'calendar' || name === 'schedule')) {
      return undefined
    }
    try {
      if (sources) {
        const { error, value } = sources[name]
        if (error) {
          throw new Error(error)
        }
        return parse(value)
      }
      return parse(await workBoardCall(context, `${name}.get`))
    } catch (error) {
      sourceHealth[name] = {
        status: 'error',
        lastError: String(error).slice(0, 300),
        lastAttemptedAt: new Date().toISOString()
      }
      return undefined
    }
  }
  const scheduleChange = z.object({
    recordId: z.string(),
    title: z.string(),
    workItemId: z.string().optional(),
    version: z.string().optional(),
    toVersion: z.string().optional(),
    qaDate: z.object({ from: z.string().optional(), to: z.string().optional() }).optional(),
    releaseDate: z.object({ from: z.string().optional(), to: z.string().optional() }).optional()
  })
  let skipCalendarSync = false
  const [calendar, myOpenPrs, prStatuses, docWatch, changes] = await Promise.all([
    source('calendar', (v) => {
      const state = calendarSyncState(v)
      sourceHealth.calendar = state.health
      skipCalendarSync = state.skipAutoSync
      return mobileWorkBoardSnapshot.shape.calendar.unwrap().parse(v)
    }),
    source('myOpenPrs', (v) => mobileWorkBoardSnapshot.shape.myOpenPrs.unwrap().parse(v)),
    source('pr', (v) => mobileWorkBoardSnapshot.shape.prStatuses.unwrap().parse(v)),
    source('docWatch', (v) => {
      const docs = mobileWorkBoardSnapshot.shape.docWatch.unwrap().parse(v)
      sourceHealth.docWatch = batchHealth(
        docs.entries
          .filter((e) => !e.muted)
          .map((e) => ({
            status: e.error || e.unsupported ? 'error' : 'ready',
            lastError: e.error || (e.unsupported ? '暂不支持该资料' : undefined),
            lastAttemptedAt: e.checkedAt,
            lastSuccessAt: e.lastSuccessAt ?? (!e.error && e.latest ? e.checkedAt : undefined)
          }))
      )
      return docs
    }),
    source('schedule', (v) => {
      sourceHealth.schedule = syncHealth(v)
      const { unreadDiff } = z
        .object({
          unreadDiff: z
            .object({
              added: z.array(scheduleChange),
              versionChanged: z.array(scheduleChange),
              updated: z.array(scheduleChange),
              deleted: z.array(scheduleChange).optional()
            })
            .optional()
        })
        .parse(v)
      if (!unreadDiff) {
        return []
      }
      return (['added', 'versionChanged', 'updated', 'deleted'] as const).flatMap((kind) =>
        (unreadDiff[kind] ?? []).map((row) => ({
          key: `${kind}:${row.recordId}`,
          title: [
            row.title,
            kind === 'deleted' && '已从排期移除',
            row.qaDate && `提测 ${row.qaDate.to ?? '—'}`,
            row.releaseDate && `发版 ${row.releaseDate.to ?? '—'}`
          ]
            .filter(Boolean)
            .join(' · '),
          workItemId: row.workItemId,
          version: row.toVersion ?? row.version
        }))
      )
    })
  ])
  // 历史 PR 缓存不代表活跃 Work 的健康状态。
  const urls = new Set(
    board.items
      .filter((i) => !['done', 'canceled'].includes(i.status))
      .flatMap(workPrUrls)
      .flatMap((raw) => parseGitHubPrUrl(raw)?.url ?? [])
  )
  const staleUrls: string[] = []
  if (prStatuses) {
    sourceHealth.pr = batchHealth(
      Array.from(urls, (url) => {
        const pr = prStatuses[url]
        const lastAttemptedAt = pr?.lastAttemptedAt ?? pr?.fetchedAt
        if (
          !pr ||
          ((pr.state !== 'MERGED' || pr.error) &&
            (!lastAttemptedAt || Date.now() - Date.parse(lastAttemptedAt) >= 60_000))
        ) {
          staleUrls.push(url)
        }
        return {
          status: pr?.error ? 'error' : 'ready',
          lastError: pr?.error,
          lastAttemptedAt,
          lastSuccessAt: pr?.fetchedAt
        }
      })
    )
  }
  const scheduleChanges = changes ?? []
  const recent = attempts.get(context.runtime) ?? new Map<string, number>()
  attempts.set(context.runtime, recent)
  function refresh(name: string, operation: string, cooldown: number, input: object = {}) {
    const last = Math.max(
      recent.get(name) ?? 0,
      name === 'pr' ? 0 : Date.parse(sourceHealth[name]?.lastAttemptedAt ?? '1970-01-01') || 0
    )
    if (Date.now() - last < cooldown) {
      return
    }
    recent.set(name, Date.now())
    void workBoardCall(context, operation, input).catch((error) =>
      console.warn('任务中心刷新失败', name, error)
    )
  }
  if (!(myOpenPrs?.retryAt && Date.now() < myOpenPrs.retryAt)) {
    refresh('myOpenPrs', 'myOpenPrs.refresh', 120_000)
  }
  refresh('pr', 'pr.refresh', params?.refresh ? 60_000 : 120_000, { urls: staleUrls })
  if (params?.refresh) {
    if (releaseManagementEnabled && !skipCalendarSync) {
      refresh('calendar', 'calendar.sync', 3600_000)
    }
    refresh('docWatch', 'docWatch.refresh', 60_000)
    if (releaseManagementEnabled && sourceHealth.schedule.status !== 'unconfigured') {
      refresh('schedule', 'schedule.sync', 1800_000)
    }
  }
  const targets = board.items
    .filter(
      (item) =>
        (item.display?.status ?? item.status) !== 'done' &&
        (item.display?.status ?? item.status) !== 'canceled'
    )
    .map((item) =>
      workUnreadTarget.parse({ ...item, orcaSessions: item.orcaSessions ?? undefined })
    )
  const prev = unreadScopes.get(context.runtime)
  const scope =
    prev && isDeepStrictEqual(prev.targets, targets)
      ? prev
      : { targets, version: (prev?.version ?? 0) + 1 }
  unreadScopes.set(context.runtime, scope)
  return {
    releaseManagementEnabled,
    sourceHealth,
    unreadScopeVersion: targets.length ? scope.version : undefined,
    mobilePinnedCollapsed: board.mobilePinnedCollapsed,
    dataReviewDispatches: board.dataReviewDispatches,
    dataReviewAcks: board.dataReviewAcks,
    pinnedWorkIds: board.pinnedWorkIds,
    calendar,
    prStatuses,
    myOpenPrs,
    docWatch,
    scheduleChanges,
    scheduleUnreadCount: scheduleChanges.length,
    items: board.items.map(
      ({
        groupName,
        display,
        workspaceGitStatus,
        orcaCoordinator,
        orcaSessions,
        orcaWorktreeIds,
        ...item
      }) => {
        const repositories = workspaceGitStatus?.repositories ?? []
        return {
          ...item,
          waitingPrompts: item.waitingPrompts?.length ? item.waitingPrompts : undefined,
          hasPendingQuestions: Boolean(display?.pendingQuestionThreadIds?.length),
          sessions: projectSessions(orcaSessions, orcaCoordinator, item.waitingPrompts),
          coordinator: mobileWorkBoardItem.shape.coordinator.parse(
            orcaSessions?.find(
              (session) => `orca:${session.kind}:${session.sessionId}` === orcaCoordinator
            )
          ),
          primaryWorktreeId: orcaWorktreeIds?.[0],
          group: groupName,
          status: display?.status ?? item.status,
          originalStatus: item.status,
          running: !!display?.runningCount,
          repos: repositories.map((repo) => repo.name),
          cleanRepos: repositories
            .filter((repo) => !repo.error && repo.hasChanges === false)
            .map((repo) => repo.name),
          modifiedRepos: repositories
            .filter((repo) => !repo.error && repo.hasChanges === true)
            .map((repo) => repo.name)
        }
      }
    )
  }
}
