import { recordUsage } from '../work-board/record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import { MyOpenPrsRefresh, WorkPrRefresh } from '../../../../../shared/work-items/work-board-params'

export const MOBILE_MY_OPEN_PRS_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.myOpenPrs.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'myOpenPrs.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.myOpenPrs.refresh',
    permission: 'workspace',
    share: 'not-shared',
    params: MyOpenPrsRefresh,
    handler: async (p, c) => workBoardCall(c, 'myOpenPrs.refresh', p)
  })
]

export const WORK_BOARD_PR_METHODS = [
  defineMethod({
    name: 'workBoard.myOpenPrs.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'myOpenPrs.get')
  }),
  defineMethod({
    name: 'workBoard.myOpenPrs.refresh',
    permission: 'workspace',
    share: 'not-shared',
    params: MyOpenPrsRefresh,
    handler: async (p, c) => workBoardCall(c, 'myOpenPrs.refresh', p)
  }),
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
