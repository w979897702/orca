import { MOBILE_DOC_WATCH_METHODS } from '../work-board/work-board-doc-watch-methods'
import { MOBILE_WORK_BOARD_REVIEW_METHODS } from '../work-board/work-board-review-methods'
import { isDeepStrictEqual } from 'node:util'
import type { WorkUnreadTarget } from '../../../../../shared/work-items/work-board-session'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  mobileWorkBoardItem,
  mobileWorkBoardSnapshot,
  workUnreadTarget
} from '../../../../../shared/work-items/mobile-work-board'
import { defineMethod } from '../../core'

import type { RpcContext } from '../../core'
import {
  workBoardCall,
  createWork,
  openCoordinator,
  workActor
} from '../work-board/host-work-board'
import {
  WorkUnreadWatch,
  WorkCreate,
  MobileWorkPins,
  WorkUpdate,
  WorkStageSet,
  MobileWorkStageRun,
  WorkAutoPilotSet,
  WorkId,
  WorkCoordinator
} from '../../../../../shared/work-items/work-board-params'
const displayedBoard = lazyZodSchema(() =>
  z.object({
    mobilePinnedCollapsed: mobileWorkBoardSnapshot.shape.mobilePinnedCollapsed,
    dataReviewAcks: mobileWorkBoardSnapshot.shape.dataReviewAcks,
    pinnedWorkIds: mobileWorkBoardSnapshot.shape.pinnedWorkIds,
    items: z.array(
      mobileWorkBoardItem
        .omit({
          group: true,
          repos: true,
          modifiedRepos: true,
          cleanRepos: true,
          coordinator: true
        })
        .extend({
          orcaWorktreeIds: workUnreadTarget.shape.orcaWorktreeIds,
          orcaCoordinator: z.string().nullish(),
          orcaSessions: z.array(mobileWorkBoardItem.shape.coordinator.unwrap()).nullish(),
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
              pendingQuestionThreadIds: z.array(z.string()).optional()
            })
            .optional()
        })
    )
  })
)

// 使用主机最近一次任务快照中的会话绑定来计算未读。
const unreadScopes = new WeakMap<
  RpcContext['runtime'],
  { targets: WorkUnreadTarget[]; version: number }
>()

async function readBoard(_params: unknown, context: RpcContext) {
  const scheduleChange = z.object({
    recordId: z.string(),
    title: z.string(),
    workItemId: z.string().optional(),
    version: z.string().optional(),
    toVersion: z.string().optional()
  })
  const [snapshot, calendar, prStatuses, docWatch, scheduleChanges] = await Promise.all([
    workBoardCall(context, 'list', { includeStageContext: true }),
    workBoardCall(context, 'calendar.get')
      .then((value) => mobileWorkBoardSnapshot.shape.calendar.parse(value))
      .catch(() => undefined),
    workBoardCall(context, 'pr.get')
      .then((value) => mobileWorkBoardSnapshot.shape.prStatuses.parse(value))
      .catch(() => undefined),
    workBoardCall(context, 'docWatch.get').then((v) =>
      mobileWorkBoardSnapshot.shape.docWatch.parse(v)
    ),
    workBoardCall(context, 'schedule.get')
      .then((value) => {
        const { unreadDiff } = z
          .object({
            unreadDiff: z
              .object({
                added: z.array(scheduleChange),
                versionChanged: z.array(scheduleChange),
                updated: z.array(scheduleChange)
              })
              .optional()
          })
          .parse(value)
        if (!unreadDiff) {
          return []
        }
        return (['added', 'versionChanged', 'updated'] as const).flatMap((kind) =>
          unreadDiff[kind].map((row) => ({
            key: `${kind}:${row.recordId}`,
            title: row.title,
            workItemId: row.workItemId,
            version: row.toVersion ?? row.version
          }))
        )
      })
      .catch(() => [])
  ])
  const board = displayedBoard.parse(snapshot)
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
    unreadScopeVersion: targets.length ? scope.version : undefined,
    mobilePinnedCollapsed: board.mobilePinnedCollapsed,
    dataReviewAcks: board.dataReviewAcks,
    pinnedWorkIds: board.pinnedWorkIds,
    calendar,
    prStatuses,
    docWatch,
    scheduleChanges,
    scheduleUnreadCount: scheduleChanges.length,
    items: board.items.map(
      ({ groupName, display, workspaceGitStatus, orcaCoordinator, orcaSessions, ...item }) => {
        const repositories = workspaceGitStatus?.repositories ?? []
        return {
          ...item,
          hasPendingQuestions: Boolean(display?.pendingQuestionThreadIds?.length),
          coordinator: orcaSessions?.find(
            (session) => `orca:${session.kind}:${session.sessionId}` === orcaCoordinator
          ),
          group: groupName,
          status: display?.status ?? item.status,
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

async function updateWork(p: z.infer<typeof WorkUpdate>, c: RpcContext) {
  if (p.status === 'done' && !p.confirmedTodoIds) {
    const { todos, pendingCreations } = z
      .object({
        todos: z.array(
          z.object({ id: z.string(), revision: z.number(), completedAt: z.string().nullish() })
        ),
        pendingCreations: z.array(z.object({ requestId: z.string() }))
      })
      .parse(await workBoardCall(c, 'workItems.listTodos', p.id))
    const confirmation = [
      ...todos.filter((todo) => !todo.completedAt).map((todo) => `${todo.id}:${todo.revision}`),
      ...pendingCreations.map((draft) => `draft:${draft.requestId}`)
    ]
    if (confirmation.length) {
      return { confirmation }
    }
  }
  return workBoardCall(c, 'update', p.id, p, workActor(c))
}

export const MOBILE_WORK_BOARD_METHODS = [
  ...MOBILE_DOC_WATCH_METHODS,
  defineMethod({
    name: 'mobileRelay.workBoard',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: readBoard
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.pins.set',
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkPins,
    handler: async (p, c) =>
      'ids' in p
        ? { pinnedWorkIds: await workBoardCall(c, 'setPinnedWorkIds', p.ids) }
        : {
            mobilePinnedCollapsed: await workBoardCall(
              c,
              'setMobilePinnedCollapsed',
              p.mobilePinnedCollapsed
            )
          }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.unread.watch',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUnreadWatch,
    handler: async (_p, c) => {
      if (!unreadScopes.has(c.runtime)) {
        await readBoard(undefined, c)
      }
      return c.runtime.workBoardUnread({
        kind: 'watch',
        items: unreadScopes.get(c.runtime)!.targets
      })
    }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.read',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => {
      const { item } = z
        .object({ item: workUnreadTarget })
        .parse(await workBoardCall(c, 'get', p.id))
      await c.runtime.workBoardUnread({ kind: 'read', item })
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.create',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCreate,
    handler: createWork
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUpdate,
    handler: updateWork
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.stage.set',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkStageSet,
    handler: async (p, c) => workBoardCall(c, 'workItems.setStage', p.id, p)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.stage.run',
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkStageRun,
    handler: async (p, c) => {
      const { runMobileWorkStage } = await import('./mobile-work-stage-run')
      return runMobileWorkStage(p, c)
    }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.autoPilot.set',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkAutoPilotSet,
    handler: async (p, c) => workBoardCall(c, 'workItems.setAutoPilot', p.id, p)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.coordinatorChoices',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'coordinatorChoices', p.id)
  }),
  ...MOBILE_WORK_BOARD_REVIEW_METHODS,
  defineMethod({
    name: 'mobileRelay.workBoard.openCoordinator',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinator,
    handler: openCoordinator
  })
]
