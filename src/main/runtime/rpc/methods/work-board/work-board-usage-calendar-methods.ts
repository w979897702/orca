import { recordUsage } from './record-usage'
import { WorkUsageTrack } from '#shared/work-items/feature-usage-params'
import { defineMethod } from '../../core'
import { workBoardCall, workActor } from './host-work-board'
import {
  ReleaseCalendarSync,
  ReleaseCalendarSaveVersion,
  ReleaseCalendarVersion,
  WorkCleanupCancel,
  WorkCleanupExecute,
  WorkCleanupPreview,
  WorkId
} from '#shared/work-items/work-board-params'
export const WORK_BOARD_USAGE_CALENDAR_METHODS = [
  defineMethod({
    name: 'workBoard.usage.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'usage.get')
  }),
  defineMethod({
    name: 'workBoard.usage.track',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkUsageTrack,
    handler: async (p, c) => workBoardCall(c, 'usage.track', p)
  }),
  defineMethod({
    name: 'workBoard.usage.reset',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'usage.reset')
  }),
  defineMethod({
    name: 'workBoard.calendar.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_p, c) => workBoardCall(c, 'calendar.get')
  }),
  defineMethod({
    name: 'workBoard.calendar.sync',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarSync,
    handler: async (p, c) => workBoardCall(c, 'calendar.sync', p)
  }),
  defineMethod({
    name: 'workBoard.calendar.saveVersion',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarSaveVersion,
    handler: recordUsage(
      'desktop',
      () => 'dates',
      async (p, c) => workBoardCall(c, 'calendar.saveVersion', p)
    )
  }),
  defineMethod({
    name: 'workBoard.calendar.deleteVersion',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: ReleaseCalendarVersion,
    handler: recordUsage(
      'desktop',
      () => 'dates',
      async (p, c) => workBoardCall(c, 'calendar.deleteVersion', p)
    )
  }),
  defineMethod({
    name: 'workBoard.cleanup.preview',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCleanupPreview,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return workBoardCall(c, 'cleanup.preview', p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.previewCancel',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCleanupCancel,
    handler: async (p, c) => {
      if (workActor(c).actorType === 'agent') {
        throw new Error('清理 Workspace 只能由用户确认')
      }
      return workBoardCall(c, 'cleanup.previewCancel', p)
    }
  }),
  defineMethod({
    name: 'workBoard.cleanup.execute',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkCleanupExecute,
    handler: recordUsage(
      'desktop',
      () => 'cleanup',
      async (p, c) => {
        if (workActor(c).actorType === 'agent') {
          throw new Error('清理 Workspace 只能由用户确认')
        }
        return workBoardCall(c, 'cleanup.execute', p)
      }
    )
  }),
  defineMethod({
    name: 'workBoard.cleanup.job',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkId,
    handler: async (p, c) => workBoardCall(c, 'cleanup.getJob', p.id)
  })
]
