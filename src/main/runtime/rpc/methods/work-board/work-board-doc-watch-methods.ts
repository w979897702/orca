import { recordUsage } from './record-usage'
import { DocWatchLink, DocWatchMute, DocWatchRefresh } from '#shared/work-items/work-board-params'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'

export const WORK_BOARD_DOC_WATCH_METHODS = [
  defineMethod({
    name: 'workBoard.docWatch.get',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'docWatch.get')
  }),
  defineMethod({
    name: 'workBoard.docWatch.ack',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchLink,
    handler: recordUsage(
      'desktop',
      (p) => (p.automatic ? undefined : 'ack'),
      async (p, c) => workBoardCall(c, 'docWatch.ack', p)
    )
  }),
  defineMethod({
    name: 'workBoard.docWatch.setMuted',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchMute,
    handler: recordUsage(
      'desktop',
      () => 'mute',
      async (p, c) => workBoardCall(c, 'docWatch.setMuted', p)
    )
  }),
  defineMethod({
    name: 'workBoard.docWatch.refresh',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchRefresh,
    handler: recordUsage(
      'desktop',
      (p) => (p.force ? 'check' : undefined),
      async (p, c) => workBoardCall(c, 'docWatch.refresh', p)
    )
  })
]

export const MOBILE_DOC_WATCH_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.get',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'docWatch.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.ack',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchLink,
    handler: recordUsage(
      'mobile',
      () => 'ack',
      async (p, c) => workBoardCall(c, 'docWatch.ack', p)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.setMuted',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchMute,
    handler: recordUsage(
      'mobile',
      () => 'mute',
      async (p, c) => workBoardCall(c, 'docWatch.setMuted', p)
    )
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.refresh',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchRefresh,
    handler: recordUsage(
      'mobile',
      (p) => (p.force ? 'check' : undefined),
      async (p, c) => workBoardCall(c, 'docWatch.refresh', p)
    )
  })
]
