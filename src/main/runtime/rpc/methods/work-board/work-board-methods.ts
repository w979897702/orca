import { WORK_BOARD_SCHEDULE_METHODS } from './work-board-schedule-methods'
import { WORK_BOARD_WORKSPACE_METHODS } from './work-board-workspace-methods'
import { defineMethod } from '../../core'
import { workBoardCall, createWork, openCoordinator, workActor } from './host-work-board'
import {
  ReleaseCalendarSync,
  ReleaseCalendarSaveVersion,
  ReleaseCalendarVersion,
  WorkWorkspaceRoot,
  WorkCleanupExecute,
  WorkCleanupPreview,
  WorkContext,
  WorkCoordinator,
  WorkCreate,
  WorkGroupMove,
  WorkId,
  WorkMove,
  WorkSession,
  WorkStageSet,
  WorkAutoPilotSet,
  WorkDeliverySet,
  WorkSimulator,
  WorkSimulatorSettings,
  WorkTodoDraft,
  WorkTodo,
  WorkUpdate,
  WorkVersion
} from '../../../../../shared/work-items/work-board-params'
export const WORK_BOARD_METHODS = [
  ...WORK_BOARD_WORKSPACE_METHODS,
  ...WORK_BOARD_SCHEDULE_METHODS,
  defineMethod({
    name: 'workBoard.calendar.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'calendar.get')
  }),
  defineMethod({
    name: 'workBoard.calendar.sync',
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarSync,
    handler: async (p, c) => workBoardCall(c, 'calendar.sync', p)
  }),
  defineMethod({
    name: 'workBoard.calendar.saveVersion',
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarSaveVersion,
    handler: async (p, c) => workBoardCall(c, 'calendar.saveVersion', p)
  }),
  defineMethod({
    name: 'workBoard.calendar.deleteVersion',
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: async (p, c) => workBoardCall(c, 'calendar.deleteVersion', p)
  }),
  defineMethod({
    name: 'workBoard.settings.updateSimulators',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulatorSettings,
    handler: async (p, c) => workBoardCall(c, 'workspaces.updateSimulators', p)
  }),
  defineMethod({
    name: 'workBoard.settings.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRoot,
    handler: async (p, c) => workBoardCall(c, 'workspaces.updateSettings', p)
  }),
  defineMethod({
    name: 'workBoard.deleteWithCleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkVersion,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return workBoardCall(c, 'deleteWithCleanup', p.id, p)
    }
  }),

  defineMethod({
    name: 'workBoard.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'list')
  }),
  defineMethod({
    name: 'workBoard.get',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'get', p.id)
  }),
  defineMethod({
    name: 'workBoard.create',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCreate,
    handler: createWork
  }),
  defineMethod({
    name: 'workBoard.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUpdate,
    handler: async (p, c) => {
      return workBoardCall(c, 'update', p.id, p, workActor(c))
    }
  }),
  defineMethod({
    name: 'workBoard.autoPilot.set',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkAutoPilotSet,
    handler: async (p, c) => workBoardCall(c, 'workItems.setAutoPilot', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.delivery.set',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeliverySet,
    handler: async ({ id, ...patch }, c) => workBoardCall(c, 'workItems.setDelivery', id, patch)
  }),
  defineMethod({
    name: 'workBoard.stage.set',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkStageSet,
    handler: async (p, c) => workBoardCall(c, 'workItems.setStage', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkVersion,
    handler: async (p, c) => workBoardCall(c, 'deleteItem', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.undoDelete',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'undoDelete', p.id)
  }),
  defineMethod({
    name: 'workBoard.move',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkMove,
    handler: async (p, c) => {
      return workBoardCall(c, 'move', p.id, p, workActor(c))
    }
  }),
  defineMethod({
    name: 'workBoard.group.move',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkGroupMove,
    handler: async (p, c) => workBoardCall(c, 'workItems.moveGroup', p)
  }),
  defineMethod({
    name: 'workBoard.todos.drafts',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workItems.listTodoDrafts', p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.changeDraft',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkTodoDraft,
    handler: async (p, c) => workBoardCall(c, 'workItems.changeTodoDraft', p.id, p, workActor(c))
  }),
  defineMethod({
    name: 'workBoard.todos.list',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workItems.listTodos', p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.change',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkTodo,
    handler: async (p, c) => workBoardCall(c, 'workItems.changeTodo', p.id, p, workActor(c))
  }),
  defineMethod({
    name: 'workBoard.context',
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
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'coordinatorChoices', p.id)
  }),
  defineMethod({
    name: 'workBoard.openCoordinator',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCoordinator,
    handler: openCoordinator
  }),
  defineMethod({
    name: 'workBoard.sessions.link',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSession,
    handler: async (p, c) => workBoardCall(c, 'linkSession', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.cleanup.preview',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCleanupPreview,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return workBoardCall(c, 'cleanup.preview', p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.execute',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCleanupExecute,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return workBoardCall(c, 'cleanup.execute', p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.job',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'cleanup.getJob', p.id)
  }),
  defineMethod({
    name: 'workBoard.settings',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'workspaces.getSettings')
  }),
  defineMethod({
    name: 'workBoard.simulator.acquire',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'acquire', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.release',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'release', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.reclaim',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'reclaim', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.status',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'status', p, c.orchestrationCaller?.orcaSessionId)
  })
]
