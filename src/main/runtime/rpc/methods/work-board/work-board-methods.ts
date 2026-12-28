import { WORK_BOARD_SIMULATOR_METHODS } from './work-board-simulator-methods'
import { DesktopBoardRead } from '#shared/work-items/mobile-work-board'
import { WORK_BOARD_USAGE_CALENDAR_METHODS } from './work-board-usage-calendar-methods'
import { recordUsage } from './record-usage'

import { WORK_BOARD_RESOURCE_METHODS } from './work-board-resource-methods'
import { WORK_BOARD_DOC_WATCH_METHODS } from './work-board-doc-watch-methods'
import { WORK_BOARD_REVIEW_METHODS } from './work-board-review-methods'
import { WORK_BOARD_DELIVERY_METHODS } from './work-board-delivery-methods'
import { WORK_BOARD_PR_METHODS } from './work-board-pr-methods'
import { WORK_BOARD_SCHEDULE_METHODS } from './work-board-schedule-methods'
import { WORK_BOARD_WORKSPACE_METHODS } from './work-board-workspace-methods'
import { defineMethod } from '../../core'
import { workBoardCall, createWork, openCoordinator, workActor } from './host-work-board'
import {
  WorkPins,
  WorkContext,
  WorkCoordinator,
  WorkCoordinatorHandoff,
  WorkCreate,
  WorkGroupMove,
  WorkId,
  WorkMove,
  WorkSession,
  WorkStageSet,
  WorkAutoPilotSet,
  WorkTodoDraft,
  WorkTodo,
  WorkUpdate,
  WorkVersion
} from '#shared/work-items/work-board-params'
export const WORK_BOARD_METHODS = [
  ...WORK_BOARD_USAGE_CALENDAR_METHODS,

  ...WORK_BOARD_WORKSPACE_METHODS,
  ...WORK_BOARD_SCHEDULE_METHODS,
  ...WORK_BOARD_RESOURCE_METHODS,
  ...WORK_BOARD_DOC_WATCH_METHODS,
  ...WORK_BOARD_PR_METHODS,
  ...WORK_BOARD_DELIVERY_METHODS,

  defineMethod({
    name: 'workBoard.pins.set',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkPins,
    handler: recordUsage(
      'desktop',
      (p) => ('mobilePinnedCollapsed' in p ? 'pins' : 'pin'),
      async (p, c) => ({ pinnedWorkIds: await workBoardCall(c, 'setPinnedWorkIds', p.ids) })
    )
  }),

  defineMethod({
    name: 'workBoard.deleteWithCleanup',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkVersion,
    handler: recordUsage(
      'desktop',
      () => 'deleteCleanup',
      async (p, c) => {
        if (workActor(c).actorType === 'agent') {
          throw new Error('清理 Workspace 只能由用户确认')
        }
        return workBoardCall(c, 'deleteWithCleanup', p.id, p)
      }
    )
  }),

  defineMethod({
    name: 'workBoard.list',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DesktopBoardRead,
    handler: async (p, c) => (p?.mode ? workBoardCall(c, 'snapshot', p) : workBoardCall(c, 'list'))
  }),
  defineMethod({
    name: 'workBoard.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'get', p.id)
  }),
  defineMethod({
    name: 'workBoard.create',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCreate,
    handler: recordUsage('desktop', (p) => (p.directDirectory ? 'direct' : 'create'), createWork)
  }),
  defineMethod({
    name: 'workBoard.update',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUpdate,
    handler: recordUsage(
      'desktop',
      (p, r) =>
        r && typeof r === 'object' && 'confirmation' in r
          ? undefined
          : p.deliveryScope
            ? 'deliveryScope'
            : p.status === 'done'
              ? 'complete'
              : 'edit',
      async (p, c) => {
        return workBoardCall(c, 'update', p.id, p, workActor(c))
      }
    )
  }),
  defineMethod({
    name: 'workBoard.autoPilot.set',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkAutoPilotSet,
    handler: recordUsage(
      'desktop',
      () => 'pilot',
      async (p, c) => workBoardCall(c, 'workItems.setAutoPilot', p.id, p)
    )
  }),
  defineMethod({
    name: 'workBoard.stage.set',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkStageSet,
    handler: async (p, c) => {
      if (!p.incrementRunCount || p.status !== 'in_progress') {
        return workBoardCall(c, 'workItems.setStage', p.id, p)
      }
      const { runWorkStage } = await import('./work-coordinator-handoff')
      return runWorkStage(p, c)
    }
  }),
  defineMethod({
    name: 'workBoard.delete',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkVersion,
    handler: recordUsage(
      'desktop',
      () => 'delete',
      async (p, c) => workBoardCall(c, 'deleteItem', p.id, p)
    )
  }),
  defineMethod({
    name: 'workBoard.undoDelete',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: recordUsage(
      'desktop',
      () => 'undo',
      async (p, c) => workBoardCall(c, 'undoDelete', p.id)
    )
  }),
  defineMethod({
    name: 'workBoard.move',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkMove,
    handler: recordUsage(
      'desktop',
      (p) => (p.targetStatus === 'done' ? 'complete' : 'sort'),
      async (p, c) => {
        return workBoardCall(c, 'move', p.id, p, workActor(c))
      }
    )
  }),
  defineMethod({
    name: 'workBoard.group.move',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkGroupMove,
    handler: recordUsage(
      'desktop',
      () => 'sort',
      async (p, c) => workBoardCall(c, 'workItems.moveGroup', p)
    )
  }),
  defineMethod({
    name: 'workBoard.todos.drafts',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workItems.listTodoDrafts', p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.changeDraft',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkTodoDraft,
    handler: async (p, c) => workBoardCall(c, 'workItems.changeTodoDraft', p.id, p, workActor(c))
  }),
  defineMethod({
    name: 'workBoard.todos.list',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workItems.listTodos', p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.change',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkTodo,
    handler: recordUsage(
      'desktop',
      () => 'todo',
      async (p, c) => workBoardCall(c, 'workItems.changeTodo', p.id, p, workActor(c))
    )
  }),
  defineMethod({
    name: 'workBoard.context',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkContext,
    handler: async (p, c) =>
      workBoardCall(c, 'workItems.readContext', p.id, {
        ...p,
        callerThreadId: c.orchestrationCaller?.orcaSessionId
      })
  }),
  defineMethod({
    name: 'workBoard.coordinatorChoices',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'coordinatorChoices', p.id)
  }),
  ...WORK_BOARD_REVIEW_METHODS,
  defineMethod({
    name: 'workBoard.coordinator.handoff',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinatorHandoff,
    handler: async (p, c) => {
      const { handoffWork } = await import('./work-coordinator-handoff')
      return handoffWork(p, c)
    }
  }),
  defineMethod({
    name: 'workBoard.openCoordinator',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinator,
    handler: recordUsage(
      'desktop',
      (p) => ('presentation' in p && p.presentation === 'background' ? undefined : 'coordinator'),
      openCoordinator
    )
  }),
  defineMethod({
    name: 'workBoard.sessions.link',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSession,
    handler: async (p, c) => workBoardCall(c, 'linkSession', p.id, p)
  }),

  defineMethod({
    name: 'workBoard.settings',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'workspaces.getSettings')
  }),
  ...WORK_BOARD_SIMULATOR_METHODS
]
