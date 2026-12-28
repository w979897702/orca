import { recordUsage } from './record-usage'
import { defineMethod } from '../../core'
import { workBoardCall } from './host-work-board'
import { WorkDeliverySet, WorkDeliveryReadImage } from '#shared/work-items/work-board-params'

export const WORK_BOARD_DELIVERY_METHODS = [
  defineMethod({
    name: 'workBoard.delivery.set',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeliverySet,
    handler: recordUsage(
      'desktop',
      () => 'delivery',
      async ({ id, adoptPrUrl, ...patch }, c) => {
        if (adoptPrUrl && Object.keys(patch).length) {
          throw new Error('请单独采纳 PR')
        }
        return adoptPrUrl
          ? workBoardCall(c, 'pr.adopt', id, adoptPrUrl)
          : workBoardCall(c, 'workItems.setDelivery', id, patch)
      }
    )
  }),
  defineMethod({
    name: 'workBoard.delivery.readImage',
    callers: { phone: 'refused', teammate: 'refused' },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkDeliveryReadImage,
    handler: async ({ id, path }, c) => workBoardCall(c, 'readDeliveryImage', id, path)
  })
]
