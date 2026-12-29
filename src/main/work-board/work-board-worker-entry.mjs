import { inspectWorkspaceRecord } from './workspace-worktree-inspection.mjs'
import { createFeatureUsageService } from './feature-usage-service.mjs'
import { parentPort, workerData } from 'node:worker_threads'
import { notificationScopes } from './notification-scopes.mjs'
import { readArchivedWorkspaces, readNotificationBindings } from './work-board-database.mjs'
import { openWorkBoard } from './work-board-service.mjs'
import { answerWorkBoardPort, callWorkBoardPort } from './work-board-worker-port.mjs'

const readOnlyBeforeOpen = new Map([['readArchivedWorkspaces', readArchivedWorkspaces]])
const operations = new Set([
  'resource.add',
  'resource.list',
  'docWatch.get',
  'docWatch.ack',
  'docWatch.setMuted',
  'docWatch.refresh',
  'myOpenPrs.get',
  'myOpenPrs.refresh',
  'pr.get',
  'pr.adopt',
  'pr.refresh',
  'schedule.ackDiff',
  'schedule.get',
  'schedule.sync',
  'schedule.import',
  'calendar.deleteVersion',
  'calendar.get',
  'calendar.saveVersion',
  'calendar.sync',
  'cleanup.execute',
  'cleanup.getJob',
  'cleanup.preview',
  'cleanup.previewCancel',
  'coordinatorChoices',
  'deleteItem',
  'deleteWithCleanup',
  'environments.prepare',
  'environments.preview',
  'environments.changeMobileTodo',
  'get',
  'linkSession',
  'createDirectWork',
  'importDirectWorks',
  'listImportableWorkspaces',
  'list',
  'snapshot',
  'ensureRelease',
  'setDataReviewAck',
  'setPinnedWorkIds',
  'setMobilePinnedCollapsed',
  'simulator',
  'devices.list',
  'devices.control',
  'devices.identity',
  'devices.debug',
  'devices.clipboard',
  'devices.configure',
  'devices.release',

  'store.removeRepositoryRegistration',
  'undoDelete',
  'workItems.changeTodo',
  'workItems.changeTodoDraft',
  'workItems.createItem',
  'environments.startStage',
  'workItems.setStage',
  'workItems.setAutoPilot',
  'workItems.setDelivery',
  'readDeliveryImage',
  'workItems.listTodoDrafts',
  'workItems.listTodos',
  'workItems.moveGroup',
  'workItems.readContext',
  'workspaces.addRemoteRepository',
  'workspaces.addRepository',
  'workspaces.archiveWorkspace',
  'workspaces.createRepositoryBranch',
  'workspaces.deleteWorkspace',
  'workspaces.getSettings',
  'workspaces.getWorkspace',
  'workspaces.importLocalRepository',
  'workspaces.listRepositories',
  'workspaces.listWorkspaces',
  'workspaces.moveWorkspace',
  'workspaces.removeRepository',
  'restoreWorkspace',
  'workspaces.retryWorkspace',
  'workspaces.setRepositoryBase',
  'workspaces.updateRepository',
  'workspaces.updateSettings',
  'workspaces.updateSimulators',
  'workspaces.updateWorkspace'
])
const hostCall = (operation, ...args) => callWorkBoardPort(parentPort, operation, args)
const host = {
  rekeyWorkspace: (...args) => hostCall('rekeyWorkspace', ...args),
  retryArchivedSessions: (id) => hostCall('retryArchivedSessions', id),
  focusSimulatorWindow: (key, devices) => hostCall('focusSimulatorWindow', key, devices),
  getWorktreePs: (...args) => hostCall('getWorktreePs', ...args),
  getChatActivityTimes: (sessions) => hostCall('getChatActivityTimes', sessions),
  listRestartPrompts: () => hostCall('listRestartPrompts'),
  listWorkspaceSessions: (id) => hostCall('listWorkspaceSessions', id),
  listVisibleRepos: () => hostCall('listVisibleRepos'),
  deleteProjectHostSetup: (...args) => hostCall('deleteProjectHostSetup', ...args),
  addRepo: (...args) => hostCall('addRepo', ...args),
  updateProjectHostSetup: (...args) => hostCall('updateProjectHostSetup', ...args),
  showManagedWorktree: (...args) => hostCall('showManagedWorktree', ...args),
  updateManagedWorktreeMeta: (...args) => hostCall('updateManagedWorktreeMeta', ...args),
  openAgentSessionRecordStore: () => ({ getRecord: (id) => hostCall('getSessionRecord', id) })
}
const usage = createFeatureUsageService(workerData.userData)
let opening
let maintenance
parentPort.on('message', (request) => {
  if (request.operation === 'boardChanged' && !request.reply) {
    maintenance?.changed(request.kind)
    return
  }
  void answerWorkBoardPort(request, async () => {
    const { operation, args } = request
    if (operation === 'notificationScopes') {
      const { worktrees } = await host.getWorktreePs(10000, true, false, undefined, {
        includeSidebarHidden: true
      })
      return notificationScopes(worktrees, readNotificationBindings(workerData.userData))
    }
    const readOnly = readOnlyBeforeOpen.get(operation)
    if (readOnly) {
      return readOnly(workerData.userData, ...args)
    }
    if (operation === 'usage.track') {
      return usage.track(args[0])
    }
    if (operation === 'usage.get') {
      return usage.get()
    }
    if (operation === 'usage.reset') {
      return usage.reset()
    }
    if (operation === 'usage.flush') {
      return usage.flush()
    }
    opening ??= openWorkBoard(workerData.userData, host, workerData.options, usage)
      .then((board) => {
        maintenance = board.maintenance
        setTimeout(() => maintenance.start(), 1000).unref()
        return board
      })
      .catch((error) => {
        opening = undefined
        throw error
      })
    const board = await opening
    const write =
      ![
        'snapshot',
        'get',
        'list',
        'listImportableWorkspaces',
        'coordinatorChoices',
        'cleanup.previewCancel',
        'readDeliveryImage'
      ].includes(operation) &&
      !/\.(get|getJob|getSettings|getWorkspace|list|listRepositories|listTodos|listTodoDrafts|listWorkspaces|readContext|preview)$/.test(
        operation
      )
    if (write) {
      board.invalidate()
    }
    try {
      const result = await dispatch(board, operation, args, request)
      if (operation === 'snapshot' || operation === 'list') {
        board.maintenance.observe(result.items)
      } else if (operation === 'get') {
        board.maintenance.observe([result.item])
      } else if (operation === 'workspaces.deleteWorkspace') {
        board.maintenance.purgeOrphans()
      }
      return result
    } finally {
      if (write) {
        board.invalidate()
      }
    }
  })
})
async function dispatch(board, operation, args, request) {
  if (
    operation === 'runPreReviewRegression' ||
    operation === 'runFactAudit' ||
    operation === 'runDataReview'
  ) {
    return board[operation](...args, (id, instruction) =>
      callWorkBoardPort(request.reply, 'dispatch', [id, instruction])
    )
  }
  if (operation === 'openCoordinator') {
    const [id, selected, reviewCompletedWork] = args
    return board.openCoordinator(
      id,
      selected,
      (worktree, route) => callWorkBoardPort(request.reply, 'launch', [worktree, route]),
      reviewCompletedWork
    )
  }
  if (operation === 'move' || operation === 'update') {
    return board.mutate(operation, ...args)
  }
  if (operation === 'workspaces.getWorkspace') {
    return inspectWorkspaceRecord(board.workspaces.getWorkspaceRecord(args[0]))
  }
  if (!operations.has(operation)) {
    throw new Error('未知的任务中心操作')
  }
  const [group, nested] = operation.split('.')
  const target = nested ? board[group] : board
  return target[nested ?? group](...args)
}
