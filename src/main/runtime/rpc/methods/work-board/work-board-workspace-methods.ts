import { WORK_BOARD_REPOSITORY_METHODS } from './work-board-repositories-methods'
import { recordUsage } from '../work-board/record-usage'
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
  WorkRepositoryPreview,
  WorkId,
  WorkWorkspaceUpdate,
  WorkPermanentDelete,
  WorkWorkspaceRepository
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
    handler: recordUsage(
      'desktop',
      (p) => p.action,
      async (p, c) => desktopDeviceCall(c, 'devices.control', p)
    )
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
    handler: recordUsage(
      'desktop',
      (p) => p.action,
      async (p, c) => desktopDeviceCall(c, 'devices.debug', p)
    )
  }),
  defineMethod({
    name: 'workBoard.devices.clipboard',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceClipboard,
    handler: recordUsage(
      'desktop',
      (p) => p.direction,
      async (p, c) => {
        return desktopDeviceCall(c, 'devices.clipboard', p, simulatorClipboardApk())
      }
    )
  }),
  defineMethod({
    name: 'workBoard.devices.configure',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceConfig,
    handler: recordUsage(
      'desktop',
      (p) => ('pool' in p.patch ? 'pool' : 'configure'),
      async (p, c) => desktopDeviceCall(c, 'devices.configure', p)
    )
  }),
  defineMethod({
    name: 'workBoard.devices.release',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeviceRelease,
    handler: recordUsage(
      'desktop',
      () => 'release',
      async (p, c) => desktopDeviceCall(c, 'devices.release', p)
    )
  }),

  defineMethod({
    name: 'workBoard.settings.updateSimulators',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulatorSettings,
    handler: recordUsage(
      'desktop',
      () => 'pool',
      async (p, c) => workBoardCall(c, 'workspaces.updateSimulators', p)
    )
  }),
  defineMethod({
    name: 'workBoard.settings.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRoot,
    handler: async ({ workspaceRoot, releaseManagementEnabled }, c) =>
      workBoardCall(c, 'workspaces.updateSettings', { workspaceRoot, releaseManagementEnabled })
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
    handler: recordUsage(
      'desktop',
      () => 'import',
      async (p, c) => workBoardCall(c, 'importDirectWorks', p, workActor(c))
    )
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
    handler: recordUsage(
      'desktop',
      () => 'retry',
      async (p, c) => workBoardCall(c, 'workspaces.retryWorkspace', p.id, p)
    )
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
    name: 'workBoard.workspace.repository.preview',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkRepositoryPreview,
    handler: async (p, c) => workBoardCall(c, 'environments.preview', p)
  }),
  defineMethod({
    name: 'workBoard.workspace.prepare',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkPrepare,
    handler: recordUsage(
      'desktop',
      () => 'prepare',
      async (p, c) => workBoardCall(c, 'environments.prepare', p.id, p)
    )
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
    handler: recordUsage(
      'desktop',
      (p) => ('androidSimulator' in p || 'iosSimulator' in p ? 'bind' : undefined),
      async (p, c) => workBoardCall(c, 'workspaces.updateWorkspace', p.id, p)
    )
  }),
  defineMethod({
    name: 'workBoard.workspace.archive',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => await workBoardCall(c, 'workspaces.archiveWorkspace', p.id)
  }),
  defineMethod({
    name: 'workBoard.workspace.restore',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'restoreWorkspace', p.id)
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
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'workspaces.addRepository', p.id, p)
    )
  }),
  defineMethod({
    name: 'workBoard.workspace.repository.remove',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkWorkspaceRepository,
    handler: recordUsage(
      'desktop',
      () => 'manageRepo',
      async (p, c) => workBoardCall(c, 'workspaces.removeRepository', p.id, p.repositoryId)
    )
  }),
  ...WORK_BOARD_REPOSITORY_METHODS
]
