import { readBoard, unreadScopes } from './mobile-work-board-snapshot'
import { recordUsage } from '../work-board/record-usage'
import { MobileWorkUsageTrack } from '../../../../../shared/work-items/feature-usage-params'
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

export const MOBILE_WORK_BOARD_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.usage.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'usage.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.usage.track',
    permission: 'workspace',
    share: 'not-shared',
    params: MobileWorkUsageTrack,
    handler: async (p, c) => workBoardCall(c, 'usage.track', { ...p, source: 'mobile' })
  }),

  ...MOBILE_DOC_WATCH_METHODS,
  ...MOBILE_MY_OPEN_PRS_METHODS,
  defineMethod({
    name: 'mobileRelay.workBoard',
    permission: 'workspace',
    share: 'not-shared',
    params: MobileBoardRead,
    handler: readBoard
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.pins.set',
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
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUnreadWatch,
    handler: async (_p, c) => {
      if (!unreadScopes.has(c.runtime)) {
        await readBoard({ mode: 'summary' }, c)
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
    handler: recordUsage('mobile', (p) => (p.directDirectory ? 'direct' : 'create'), createWork)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.update',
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
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'restoreWorkspace', p.id)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.todos.list',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) =>
      mobileWorkTodos.parse(await workBoardCall(c, 'workItems.listTodos', p.id))
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.todos.change',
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
    permission: 'workspace',
    share: 'not-shared',
    params: WorkStageSet,
    handler: recordUsage(
      'mobile',
      () => 'state',
      async (p, c) => workBoardCall(c, 'workItems.setStage', p.id, p)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.stage.run',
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
    handler: recordUsage(
      'mobile',
      (p) => ('presentation' in p && p.presentation === 'background' ? undefined : 'coordinator'),
      openCoordinator
    )
  })
]
