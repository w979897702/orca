import { recordUsage } from './record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import {
  WorkId,
  WorkLocalRepository,
  WorkRemoteRepository,
  WorkRepositoryUpdate
} from '#shared/work-items/work-board-params'
export const WORK_BOARD_REPOSITORY_METHODS = [
  defineMethod({
    name: 'workBoard.repositories.list',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'workspaces.listRepositories')
  }),
  defineMethod({
    name: 'workBoard.repositories.import',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkLocalRepository,
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'workspaces.importLocalRepository', p)
    )
  }),
  defineMethod({
    name: 'workBoard.repositories.addRemote',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRemoteRepository,
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'workspaces.addRemoteRepository', p)
    )
  }),
  defineMethod({
    name: 'workBoard.repositories.remove',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'store.removeRepositoryRegistration', p.id)
    )
  }),
  defineMethod({
    name: 'workBoard.repositories.update',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRepositoryUpdate,
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'workspaces.updateRepository', p.id, p)
    )
  })
]
