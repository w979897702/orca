import { createFeatureUsageService } from './feature-usage-service.mjs'
import { parentPort, workerData } from 'node:worker_threads'
import { openWorkBoard } from './work-board-service.mjs'
import { answerWorkBoardPort, callWorkBoardPort } from './work-board-worker-port.mjs'

const operations = new Set([
  'resource.add',
  'resource.list',
  'docWatch.get',
  'docWatch.ack',
  'docWatch.setMuted',
  'docWatch.refresh',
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
  'coordinatorChoices',
  'deleteItem',
  'deleteWithCleanup',
  'environments.prepare',
  'environments.changeMobileTodo',
  'get',
  'linkSession',
  'createDirectWork',
  'importDirectWorks',
  'listImportableWorkspaces',
  'list',
  'snapshot',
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
  'workspaces.restoreWorkspace',
  'workspaces.retryWorkspace',
  'workspaces.setRepositoryBase',
  'workspaces.updateRepository',
  'workspaces.updateSettings',
  'workspaces.updateSimulators',
  'workspaces.updateWorkspace'
])
const hostCall = (operation, ...args) => callWorkBoardPort(parentPort, operation, args)
const host = {
  focusSimulatorWindow: (key, devices) => hostCall('focusSimulatorWindow', key, devices),
  getWorktreePs: (...args) => hostCall('getWorktreePs', ...args),
  getChatActivityTimes: (sessions) => hostCall('getChatActivityTimes', sessions),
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
parentPort.on('message', (request) => {
  void answerWorkBoardPort(request, async () => {
    const { operation, args } = request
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
        setTimeout(() => board.maintenance.start(), 1000).unref()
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
        'readDeliveryImage'
      ].includes(operation) &&
      !/\.(get|getJob|getSettings|getWorkspace|list|listRepositories|listTodos|listTodoDrafts|listWorkspaces|readContext|preview)$/.test(
        operation
      )
    if (write) {
      board.invalidate()
    }
    try {
      return await dispatch(board, operation, args, request)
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
  if (operation === 'move') {
    return board.environments.syncItem(board.workItems.moveItem(...args))
  }
  if (operation === 'update') {
    return board.workItems.updateItem(...args)
  }
  if (!operations.has(operation)) {
    throw new Error('未知的任务中心操作')
  }
  const [group, nested] = operation.split('.')
  const target = nested ? board[group] : board
  return target[nested ?? group](...args)
}
