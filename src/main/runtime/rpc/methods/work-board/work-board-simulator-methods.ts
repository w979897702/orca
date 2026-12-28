import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import {
  WorkSimulator,
  WorkSimulatorControl,
  WorkSimulatorStatus
} from '#shared/work-items/work-board-params'

export const WORK_BOARD_SIMULATOR_METHODS = [
  defineMethod({
    name: 'workBoard.simulator.acquire',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'acquire', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.start',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulatorControl,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'start', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.stop',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulatorControl,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'stop', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.release',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'release', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.reclaim',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulator,
    handler: async (p, c) =>
      workBoardCall(c, 'simulator', 'reclaim', p, c.orchestrationCaller?.orcaSessionId)
  }),
  defineMethod({
    name: 'workBoard.simulator.status',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkSimulatorStatus,
    handler: async (p, c) => workBoardCall(c, 'simulator', 'status', p)
  })
]
