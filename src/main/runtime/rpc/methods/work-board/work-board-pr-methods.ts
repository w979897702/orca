import { recordUsage } from './record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import { MyOpenPrsRefresh, WorkPrRefresh } from '#shared/work-items/work-board-params'

export const MOBILE_MY_OPEN_PRS_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.myOpenPrs.get',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'myOpenPrs.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.myOpenPrs.refresh',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MyOpenPrsRefresh,
    handler: async (p, c) => workBoardCall(c, 'myOpenPrs.refresh', p)
  })
]

export const WORK_BOARD_PR_METHODS = [
  defineMethod({
    name: 'workBoard.myOpenPrs.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'myOpenPrs.get')
  }),
  defineMethod({
    name: 'workBoard.myOpenPrs.refresh',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: MyOpenPrsRefresh,
    handler: async (p, c) => workBoardCall(c, 'myOpenPrs.refresh', p)
  }),
  defineMethod({
    name: 'workBoard.pr.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'pr.get')
  }),
  defineMethod({
    name: 'workBoard.pr.refresh',
    callers: { phone: 'refused', teammate: 'refused' },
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
