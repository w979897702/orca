import { recordUsage } from './record-usage'
import { defineMethod } from '../../core'
import { workActor, workBoardCall } from './host-work-board'
import {
  ReleaseCalendarVersion,
  ReleaseActionRun,
  DataReviewRun,
  DataReviewAck
} from '#shared/work-items/work-board-params'
export const WORK_BOARD_REVIEW_METHODS = [
  defineMethod({
    name: 'workBoard.release.ensure',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: recordUsage(
      'desktop',
      () => 'create',
      async (p, c) => workBoardCall(c, 'ensureRelease', p, workActor(c))
    )
  }),
  defineMethod({
    name: 'workBoard.ackDataReview',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewAck,
    handler: async (p, c) => ({
      dataReviewAcks: await workBoardCall(c, 'setDataReviewAck', p.version, p.window)
    })
  }),
  defineMethod({
    name: 'workBoard.runDataReview',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewRun,
    handler: recordUsage(
      'desktop',
      () => 'data',
      async (p, c) => (await import('./run-fact-audit')).runDataReview(p, c)
    )
  }),
  defineMethod({
    name: 'workBoard.release.runPreReviewRegression',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseActionRun,
    handler: recordUsage(
      'desktop',
      () => 'regression',
      async (p, c) => (await import('./run-fact-audit')).runPreReviewRegression(p, c)
    )
  }),
  defineMethod({
    name: 'workBoard.runFactAudit',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseActionRun,
    handler: recordUsage(
      'desktop',
      () => 'fact',
      async (p, c) => {
        const { runFactAudit } = await import('./run-fact-audit')
        return runFactAudit(p, c)
      }
    )
  })
]
export const MOBILE_WORK_BOARD_REVIEW_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.release.ensure',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: recordUsage(
      'mobile',
      () => 'create',
      async (p, c) => workBoardCall(c, 'ensureRelease', p, workActor(c))
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.ackDataReview',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewAck,
    handler: async (p, c) => ({
      dataReviewAcks: await workBoardCall(c, 'setDataReviewAck', p.version, p.window)
    })
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.runDataReview',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DataReviewRun,
    handler: recordUsage(
      'mobile',
      () => 'data',
      async (p, c) => (await import('./run-fact-audit')).runDataReview(p, c)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.release.runPreReviewRegression',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseActionRun,
    handler: recordUsage(
      'mobile',
      () => 'regression',
      async (p, c) => (await import('./run-fact-audit')).runPreReviewRegression(p, c)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.runFactAudit',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseActionRun,
    handler: recordUsage(
      'mobile',
      () => 'fact',
      async (p, c) => {
        const { runFactAudit } = await import('./run-fact-audit')
        return runFactAudit(p, c)
      }
    )
  })
]
