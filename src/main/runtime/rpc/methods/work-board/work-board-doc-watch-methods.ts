import {
  DocWatchLink,
  DocWatchMute,
  DocWatchRefresh
} from '../../../../../shared/work-items/work-board-params'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'

export const WORK_BOARD_DOC_WATCH_METHODS = [
  defineMethod({
    name: 'workBoard.docWatch.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'docWatch.get')
  }),
  defineMethod({
    name: 'workBoard.docWatch.ack',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchLink,
    handler: async (p, c) => workBoardCall(c, 'docWatch.ack', p)
  }),
  defineMethod({
    name: 'workBoard.docWatch.setMuted',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchMute,
    handler: async (p, c) => workBoardCall(c, 'docWatch.setMuted', p)
  }),
  defineMethod({
    name: 'workBoard.docWatch.refresh',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchRefresh,
    handler: async (p, c) => workBoardCall(c, 'docWatch.refresh', p)
  })
]

export const MOBILE_DOC_WATCH_METHODS = [
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, c) => workBoardCall(c, 'docWatch.get')
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.ack',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchLink,
    handler: async (p, c) => workBoardCall(c, 'docWatch.ack', p)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.setMuted',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchMute,
    handler: async (p, c) => workBoardCall(c, 'docWatch.setMuted', p)
  }),
  defineMethod({
    name: 'mobileRelay.workBoard.docWatch.refresh',
    permission: 'workspace',
    share: 'not-shared',
    params: DocWatchRefresh,
    handler: async (p, c) => workBoardCall(c, 'docWatch.refresh', p)
  })
]
