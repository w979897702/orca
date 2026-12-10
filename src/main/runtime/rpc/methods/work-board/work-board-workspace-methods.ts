import type { RpcContext } from '../../core'
import { simulatorClipboardApk } from '../../../../work-board/simulator-window-resources'
import { simulatorWindowState } from '../../../../work-board/simulator-window-state'
import { defineMethod } from '../../core'
import { workBoardCall, workActor } from './host-work-board'
import {
  WorkWorkspaceRoot,
  WorkSimulatorSettings,
  WorkDeviceControl,
  WorkDeviceTarget,
  WorkDeviceDebug,
  WorkDeviceClipboard,
  WorkDeviceConfig,
  WorkDeviceRelease,
  WorkImportDirect,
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
function desktopDeviceCall(context: RpcContext, operation: string, ...args: unknown[]) {
  if (context.caller?.kind !== 'desktop') {
    throw new Error('请从本机任务中心操作设备')
  }
  return workBoardCall(context, operation, ...args)
}
export const WORK_BOARD_WORKSPACE_METHODS = [
  defineMethod({
    name: 'workBoard.devices.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => desktopDeviceCall(c, 'devices.list', simulatorWindowState.warning)
  }),
  defineMethod({
    name: 'workBoard.devices.control',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceControl,
    handler: async (p, c) => desktopDeviceCall(c, 'devices.control', p)
  }),
  defineMethod({
    name: 'workBoard.devices.identity',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceTarget,
    handler: async (p, c) => desktopDeviceCall(c, 'devices.identity', p)
  }),
  defineMethod({
    name: 'workBoard.devices.debug',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceDebug,
    handler: async (p, c) => desktopDeviceCall(c, 'devices.debug', p)
  }),
  defineMethod({
    name: 'workBoard.devices.clipboard',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceClipboard,
    handler: async (p, c) => {
      return desktopDeviceCall(c, 'devices.clipboard', p, simulatorClipboardApk())
    }
  }),
  defineMethod({
    name: 'workBoard.devices.configure',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceConfig,
    handler: async (p, c) => desktopDeviceCall(c, 'devices.configure', p)
  }),
  defineMethod({
    name: 'workBoard.devices.release',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceRelease,
    handler: async (p, c) => desktopDeviceCall(c, 'devices.release', p)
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
    name: 'workBoard.orcaWorkspaces',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'listImportableWorkspaces')
  }),
  defineMethod({
    name: 'workBoard.importDirect',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkImportDirect,
    handler: async (p, c) => workBoardCall(c, 'importDirectWorks', p, workActor(c))
  }),

  defineMethod({
    name: 'workBoard.workspace.move',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceOrder,
    handler: async (p, c) => workBoardCall(c, 'workspaces.moveWorkspace', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.retry',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRetry,
    handler: async (p, c) => workBoardCall(c, 'workspaces.retryWorkspace', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.branch',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRepositoryBranch,
    handler: async (p, c) =>
      workBoardCall(c, 'workspaces.createRepositoryBranch', p.id, p.repositoryId, p.branchName)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.base',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRepositoryBase,
    handler: async (p, c) =>
      workBoardCall(c, 'workspaces.setRepositoryBase', p.id, p.repositoryId, p.baseBranch)
  }),
  defineMethod({
    name: 'workBoard.workspace.prepare',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkPrepare,
    handler: async (p, c) => workBoardCall(c, 'environments.prepare', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'workspaces.listWorkspaces')
  }),
  defineMethod({
    name: 'workBoard.workspace.get',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workspaces.getWorkspace', p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceUpdate,
    handler: async (p, c) => workBoardCall(c, 'workspaces.updateWorkspace', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.archive',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workspaces.archiveWorkspace', p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.restore',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'workspaces.restoreWorkspace', p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkPermanentDelete,
    handler: async (p, c) => workBoardCall(c, 'workspaces.deleteWorkspace', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.add',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRepository,
    handler: async (p, c) => workBoardCall(c, 'workspaces.addRepository', p.id, p)
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.remove',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRepository,
    handler: async (p, c) => workBoardCall(c, 'workspaces.removeRepository', p.id, p.repositoryId)
  }),
  defineMethod({
    name: 'workBoard.repositories.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'workspaces.listRepositories')
  }),
  defineMethod({
    name: 'workBoard.repositories.import',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkLocalRepository,
    handler: async (p, c) => workBoardCall(c, 'workspaces.importLocalRepository', p)
  }),
  defineMethod({
    name: 'workBoard.repositories.addRemote',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRemoteRepository,
    handler: async (p, c) => workBoardCall(c, 'workspaces.addRemoteRepository', p)
  }),
  defineMethod({
    name: 'workBoard.repositories.remove',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'store.removeRepositoryRegistration', p.id)
  }),
  defineMethod({
    name: 'workBoard.repositories.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRepositoryUpdate,
    handler: async (p, c) => workBoardCall(c, 'workspaces.updateRepository', p.id, p)
  })
]
