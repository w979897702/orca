import { recordUsage } from './record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import { ReleaseScheduleSync, ReleaseScheduleImport } from '#shared/work-items/work-board-params'

export const WORK_BOARD_SCHEDULE_METHODS = [
  defineMethod({
    name: 'workBoard.schedule.ackDiff',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'schedule.ackDiff')
  }),
  defineMethod({
    name: 'workBoard.schedule.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'schedule.get')
  }),
  defineMethod({
    name: 'workBoard.schedule.sync',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseScheduleSync,
    handler: recordUsage(
      'desktop',
      (p) => (p.url ? 'schedule' : undefined),
      async (p, c) => workBoardCall(c, 'schedule.sync', p)
    )
  }),
  defineMethod({
    name: 'workBoard.schedule.import',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseScheduleImport,
    handler: recordUsage(
      'desktop',
      () => 'importSchedule',
      async (p, c) => workBoardCall(c, 'schedule.import', p)
    )
  })
]
