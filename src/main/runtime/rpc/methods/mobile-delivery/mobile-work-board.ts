import type { WorkUnreadRequest } from '#shared/work-items/work-board-session'
import { readBoard, unreadScopes } from './mobile-work-board-snapshot'
import { recordUsage } from '../work-board/record-usage'
import { MobileWorkUsageTrack } from '#shared/work-items/feature-usage-params'
import { MOBILE_MY_OPEN_PRS_METHODS } from '../work-board/work-board-pr-methods'
import { MOBILE_DOC_WATCH_METHODS } from '../work-board/work-board-doc-watch-methods'
import { MOBILE_WORK_BOARD_REVIEW_METHODS } from '../work-board/work-board-review-methods'

import * as z from 'zod'

import {
  MobileBoardRead,
  MobileWorkTodoChange,
  mobileWorkTodos,
  pendingTodoIds,
  workUnreadTarget
} from '#shared/work-items/mobile-work-board'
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
  MobileWorkStageSet,
  MobileWorkStageRun,
  WorkAutoPilotSet,
  WorkId,
  WorkCoordinator
} from '#shared/work-items/work-board-params'
async function updateWork(p: z.infer<typeof WorkUpdate>, c: RpcContext) {
  if (p.status === 'done' && !p.confirmedTodoIds) {
    const confirmation = pendingTodoIds(
      mobileWorkTodos.parse(await workBoardCall(c, 'workItems.listTodos', p.id))
    )
    if (confirmation.length) {
      return { confirmation }
    }
  }
  return workBoardCall(c, 'update', p.id, p, workActor(c))
}

function workBoardUnread(c: RpcContext, request: WorkUnreadRequest) {
  const notifier = c.runtime.parts.window.notifier
  if (!notifier?.workBoardUnread) {
    throw new Error('runtime_unavailable')
  }
  return notifier.workBoardUnread(request)
}
export const MOBILE_WORK_BOARD_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.usage.get',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'usage.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.usage.track',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkUsageTrack,
    handler: async (p, c) => workBoardCall(c, 'usage.track', { ...p, source: 'mobile' })
  }),

  ...MOBILE_DOC_WATCH_METHODS,
  ...MOBILE_MY_OPEN_PRS_METHODS,
  defineMethod({
    name: 'mobileRelay.workBoard',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileBoardRead,
    handler: readBoard
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.pins.set',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkPins,
    handler: recordUsage(
      'mobile',
      (p) => ('mobilePinnedCollapsed' in p ? 'pins' : 'pin'),
      async (p, c) =>
        'ids' in p
          ? { pinnedWorkIds: await workBoardCall(c, 'setPinnedWorkIds', p.ids) }
          : {
              mobilePinnedCollapsed: await workBoardCall(
                c,
                'setMobilePinnedCollapsed',
                p.mobilePinnedCollapsed
              )
            }
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.unread.watch',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUnreadWatch,
    handler: async (_p, c) => {
      if (!unreadScopes.has(c.runtime)) {
        await readBoard({ mode: 'summary' }, c)
      }
      return workBoardUnread(c, {
        kind: 'watch',
        items: unreadScopes.get(c.runtime)!.targets
      })
    }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.read',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => {
      const { item } = z
        .object({ item: workUnreadTarget })
        .parse(await workBoardCall(c, 'get', p.id))
      await workBoardUnread(c, { kind: 'read', item })
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.create',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCreate,
    handler: recordUsage('mobile', (p) => (p.directDirectory ? 'direct' : 'create'), createWork)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.update',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUpdate,
    handler: recordUsage(
      'mobile',
      (p, r) =>
        r && typeof r === 'object' && 'confirmation' in r
          ? undefined
          : p.deliveryScope
            ? 'deliveryScope'
            : p.status === 'done'
              ? 'complete'
              : 'edit',
      updateWork
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.workspace.restore',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'restoreWorkspace', p.id)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.todos.list',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) =>
      mobileWorkTodos.parse(await workBoardCall(c, 'workItems.listTodos', p.id))
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.todos.change',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkTodoChange,
    handler: recordUsage(
      'mobile',
      () => 'todo',
      async (p, c) =>
        mobileWorkTodos.parse(
          await workBoardCall(c, 'environments.changeMobileTodo', p.id, p, workActor(c))
        )
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.stage.set',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkStageSet,
    handler: recordUsage(
      'mobile',
      () => 'state',
      async (p, c) => workBoardCall(c, 'workItems.setStage', p.id, p)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.stage.run',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkStageRun,
    handler: recordUsage(
      'mobile',
      (p, r) =>
        !(r && typeof r === 'object' && 'outcome' in r && r.outcome === 'recorded')
          ? undefined
          : 'action' in p
            ? ({ fix_ci: 'fixCi', address_review: 'review', review_docs: 'impact' } as const)[
                p.action
              ]
            : 'run',
      async (p, c) => {
        const { runMobileWorkStage } = await import('./mobile-work-stage-run')
        return runMobileWorkStage(p, c)
      }
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.autoPilot.set',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkAutoPilotSet,
    handler: recordUsage(
      'mobile',
      () => 'pilot',
      async (p, c) => workBoardCall(c, 'workItems.setAutoPilot', p.id, p)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.coordinatorChoices',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'coordinatorChoices', p.id)
  }),
  ...MOBILE_WORK_BOARD_REVIEW_METHODS,
  defineMethod({
    name: 'mobileRelay.workBoard.openCoordinator',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinator,
    handler: recordUsage(
      'mobile',
      (p) => ('presentation' in p && p.presentation === 'background' ? undefined : 'coordinator'),
      openCoordinator
    )
  })
]
