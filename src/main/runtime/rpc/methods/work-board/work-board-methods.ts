import { WORK_BOARD_WORKSPACE_METHODS } from './work-board-workspace-methods'
import { defineMethod } from '../../core'
import { boardFor, createWork, openCoordinator, workActor } from './host-work-board'
import {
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
  WorkSimulator,
  WorkSimulatorSettings,
  WorkTodoDraft,
  WorkTodo,
  WorkUpdate,
  WorkVersion
} from '../../../../../shared/work-items/work-board-params'
export const WORK_BOARD_METHODS = [
  ...WORK_BOARD_WORKSPACE_METHODS,
  defineMethod({
    name: 'workBoard.settings.updateSimulators',
    permission: 'workspace',
    params: WorkSimulatorSettings,
    handler: async (p, c) => (await boardFor(c)).workspaces.updateSimulators(p)
  }),
  defineMethod({
    name: 'workBoard.settings.update',
    permission: 'workspace',
    params: WorkWorkspaceRoot,
    handler: async (p, c) => (await boardFor(c)).workspaces.updateSettings(p)
  }),
  defineMethod({
    name: 'workBoard.deleteWithCleanup',
    permission: 'workspace',
    params: WorkVersion,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return (await boardFor(c)).deleteWithCleanup(p.id, p)
    }
  }),

  defineMethod({
    name: 'workBoard.list',
    permission: 'workspace',
    params: null,
    handler: async (_p, c) => (await boardFor(c)).list()
  }),
  defineMethod({
    name: 'workBoard.get',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).get(p.id)
  }),
  defineMethod({
    name: 'workBoard.create',
    permission: 'workspace',
    params: WorkCreate,
    handler: createWork
  }),
  defineMethod({
    name: 'workBoard.update',
    permission: 'workspace',
    params: WorkUpdate,
    handler: async (p, c) => {
      const board = await boardFor(c)
      return board.environments.syncItem(board.workItems.updateItem(p.id, p, workActor(c)))
    }
  }),
  defineMethod({
    name: 'workBoard.delete',
    permission: 'workspace',
    params: WorkVersion,
    handler: async (p, c) => (await boardFor(c)).deleteItem(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.undoDelete',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).undoDelete(p.id)
  }),
  defineMethod({
    name: 'workBoard.move',
    permission: 'workspace',
    params: WorkMove,
    handler: async (p, c) => {
      const board = await boardFor(c)
      return board.environments.syncItem(board.workItems.moveItem(p.id, p, workActor(c)))
    }
  }),
  defineMethod({
    name: 'workBoard.group.move',
    permission: 'workspace',
    params: WorkGroupMove,
    handler: async (p, c) => (await boardFor(c)).workItems.moveGroup(p)
  }),
  defineMethod({
    name: 'workBoard.todos.drafts',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).workItems.listTodoDrafts(p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.changeDraft',
    permission: 'workspace',
    params: WorkTodoDraft,
    handler: async (p, c) => (await boardFor(c)).workItems.changeTodoDraft(p.id, p, workActor(c))
  }),
  defineMethod({
    name: 'workBoard.todos.list',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).workItems.listTodos(p.id)
  }),
  defineMethod({
    name: 'workBoard.todos.change',
    permission: 'workspace',
    params: WorkTodo,
    handler: async (p, c) => (await boardFor(c)).workItems.changeTodo(p.id, p, workActor(c))
  }),
  defineMethod({
    name: 'workBoard.context',
    permission: 'workspace',
    params: WorkContext,
    handler: async (p, c) =>
      (await boardFor(c)).workItems.readContext(p.id, {
        ...p,
        callerThreadId: c.orchestrationCaller?.orcaSessionId
      })
  }),
  defineMethod({
    name: 'workBoard.coordinatorChoices',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).coordinatorChoices(p.id)
  }),
  defineMethod({
    name: 'workBoard.openCoordinator',
    permission: 'workspace',
    params: WorkCoordinator,
    handler: openCoordinator
  }),
  defineMethod({
    name: 'workBoard.sessions.link',
    permission: 'workspace',
    params: WorkSession,
    handler: async (p, c) => (await boardFor(c)).linkSession(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.cleanup.preview',
    permission: 'workspace',
    params: WorkCleanupPreview,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return (await boardFor(c)).cleanup.preview(p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.execute',
    permission: 'workspace',
    params: WorkCleanupExecute,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return (await boardFor(c)).cleanup.execute(p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.job',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).cleanup.getJob(p.id)
  }),
  defineMethod({
    name: 'workBoard.settings',
    permission: 'workspace',
    params: null,
    handler: async (_p, c) => (await boardFor(c)).workspaces.getSettings()
  }),
  defineMethod({
    name: 'workBoard.simulator.acquire',
    permission: 'workspace',
    params: WorkSimulator,
    handler: async (p, c) =>
      (await boardFor(c)).simulator('acquire', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.release',
    permission: 'workspace',
    params: WorkSimulator,
    handler: async (p, c) =>
      (await boardFor(c)).simulator('release', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.reclaim',
    permission: 'workspace',
    params: WorkSimulator,
    handler: async (p, c) =>
      (await boardFor(c)).simulator('reclaim', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.status',
    permission: 'workspace',
    params: WorkSimulator,
    handler: async (p, c) =>
      (await boardFor(c)).simulator('status', p, c.orchestrationCaller?.orcaSessionId)
  })
]
