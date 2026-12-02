import { defineMethod } from '../../core'
import { boardFor } from './host-work-board'
import {
  WorkWorkspaceOrder,
  WorkWorkspaceRetry,
  WorkRepositoryBranch,
  WorkRepositoryBase,
  WorkPrepare,
  WorkId,
  WorkWorkspaceUpdate,
  WorkPermanentDelete,
  WorkWorkspaceRepository,
  WorkLocalRepository,
  WorkRemoteRepository,
  WorkRepositoryUpdate
} from '../../../../../shared/work-items/work-board-params'
export const WORK_BOARD_WORKSPACE_METHODS = [
  defineMethod({
    name: 'workBoard.workspace.move',
    permission: 'workspace',
    params: WorkWorkspaceOrder,
    handler: async (p, c) => (await boardFor(c)).workspaces.moveWorkspace(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.retry',
    permission: 'workspace',
    params: WorkWorkspaceRetry,
    handler: async (p, c) => (await boardFor(c)).workspaces.retryWorkspace(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.branch',
    permission: 'workspace',
    params: WorkRepositoryBranch,
    handler: async (p, c) =>
      (await boardFor(c)).workspaces.createRepositoryBranch(p.id, p.repositoryId, p.branchName)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.base',
    permission: 'workspace',
    params: WorkRepositoryBase,
    handler: async (p, c) =>
      (await boardFor(c)).workspaces.setRepositoryBase(p.id, p.repositoryId, p.baseBranch)
  }),
  defineMethod({
    name: 'workBoard.workspace.prepare',
    permission: 'workspace',
    params: WorkPrepare,
    handler: async (p, c) => (await boardFor(c)).environments.prepare(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.list',
    permission: 'workspace',
    params: null,
    handler: async (_p, c) => (await boardFor(c)).workspaces.listWorkspaces()
  }),
  defineMethod({
    name: 'workBoard.workspace.get',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).workspaces.getWorkspace(p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.update',
    permission: 'workspace',
    params: WorkWorkspaceUpdate,
    handler: async (p, c) => (await boardFor(c)).workspaces.updateWorkspace(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.archive',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).workspaces.archiveWorkspace(p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.restore',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).workspaces.restoreWorkspace(p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.delete',
    permission: 'workspace',
    params: WorkPermanentDelete,
    handler: async (p, c) => (await boardFor(c)).workspaces.deleteWorkspace(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.add',
    permission: 'workspace',
    params: WorkWorkspaceRepository,
    handler: async (p, c) => (await boardFor(c)).workspaces.addRepository(p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.remove',
    permission: 'workspace',
    params: WorkWorkspaceRepository,
    handler: async (p, c) => (await boardFor(c)).workspaces.removeRepository(p.id, p.repositoryId)
  }),
  defineMethod({
    name: 'workBoard.repositories.list',
    permission: 'workspace',
    params: null,
    handler: async (_p, c) => (await boardFor(c)).workspaces.listRepositories()
  }),
  defineMethod({
    name: 'workBoard.repositories.import',
    permission: 'workspace',
    params: WorkLocalRepository,
    handler: async (p, c) => (await boardFor(c)).workspaces.importLocalRepository(p)
  }),
  defineMethod({
    name: 'workBoard.repositories.addRemote',
    permission: 'workspace',
    params: WorkRemoteRepository,
    handler: async (p, c) => (await boardFor(c)).workspaces.addRemoteRepository(p)
  }),
  defineMethod({
    name: 'workBoard.repositories.remove',
    permission: 'workspace',
    params: WorkId,
    handler: async (p, c) => (await boardFor(c)).store.removeRepositoryRegistration(p.id)
  }),
  defineMethod({
    name: 'workBoard.repositories.update',
    permission: 'workspace',
    params: WorkRepositoryUpdate,
    handler: async (p, c) => (await boardFor(c)).workspaces.updateRepository(p.id, p)
  })
]
