import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import {
  PreReviewRegressionRun,
  DataReviewRun,
  DataReviewAck,
  ReleaseCalendarVersion
} from '../../../../../shared/work-items/work-board-params'
export const WORK_BOARD_REVIEW_METHODS = [
  defineMethod({
    name: 'workBoard.ackDataReview',
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewAck,
    handler: async (p, c) => ({
      dataReviewAcks: await workBoardCall(c, 'setDataReviewAck', p.version, p.window)
    })
  }),
  defineMethod({
    name: 'workBoard.runDataReview',
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewRun,
    handler: async (p, c) => (await import('../work-board/run-fact-audit')).runDataReview(p, c)
  }),
  defineMethod({
    name: 'workBoard.release.runPreReviewRegression',
    permission: 'workspace',
    share: 'not-shared',
    params: PreReviewRegressionRun,
    handler: async (p, c) => (await import('./run-fact-audit')).runPreReviewRegression(p, c)
  }),
  defineMethod({
    name: 'workBoard.runFactAudit',
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: async (p, c) => {
      const { runFactAudit } = await import('../work-board/run-fact-audit')
      return runFactAudit(p, c)
    }
  })
]
export const MOBILE_WORK_BOARD_REVIEW_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.ackDataReview',
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewAck,
    handler: async (p, c) => ({
      dataReviewAcks: await workBoardCall(c, 'setDataReviewAck', p.version, p.window)
    })
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.runDataReview',
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewRun,
    handler: async (p, c) => (await import('../work-board/run-fact-audit')).runDataReview(p, c)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.release.runPreReviewRegression',
    permission: 'workspace',
    share: 'not-shared',
    params: PreReviewRegressionRun,
    handler: async (p, c) => (await import('./run-fact-audit')).runPreReviewRegression(p, c)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.runFactAudit',
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: async (p, c) => {
      const { runFactAudit } = await import('../work-board/run-fact-audit')
      return runFactAudit(p, c)
    }
  })
]
