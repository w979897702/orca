export const WORK_BOARD_SESSION_METHODS = [
  'workBoard.context',
  'workBoard.create',
  'workBoard.update',
  'workBoard.resource.add',
  'workBoard.stage.set',
  'workBoard.autoPilot.set',
  'workBoard.delivery.set',
  'workBoard.move',
  'workBoard.todos.change',
  'workBoard.todos.changeDraft',
  'workBoard.cleanup.preview',
  'workBoard.cleanup.execute',
  'workBoard.deleteWithCleanup',
  'workBoard.simulator.acquire',
  'workBoard.simulator.release',
  'workBoard.simulator.reclaim',
  'workBoard.simulator.status'
] as const
