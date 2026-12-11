import { recordUsage } from '../work-board/record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import { WorkPrRefresh } from '../../../../../shared/work-items/work-board-params'

export const WORK_BOARD_PR_METHODS = [
  defineMethod({
    name: 'workBoard.pr.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'pr.get')
  }),
  defineMethod({
    name: 'workBoard.pr.refresh',
    permission: 'workspace',
    share: 'not-shared',
    params: WorkPrRefresh,
    handler: recordUsage(
      'desktop',
      (p) => (p.workId ? 'pr' : undefined),
      async (p, c) => workBoardCall(c, 'pr.refresh', p)
    )
  })
]
