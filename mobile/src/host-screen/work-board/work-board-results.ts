import type { Translate } from '../../i18n/mobile-i18n'
import * as z from 'zod'
import { docWatchSnapshot } from '../../../../src/shared/work-items/doc-watch'
import { mobileWorkBoardItem } from '../../../../src/shared/work-items/mobile-work-board'
export const coordinator = mobileWorkBoardItem.shape.coordinator.unwrap()
export const mutationResult = z.object({
  confirmation: z.array(z.string()).optional(),
  contextSyncWarning: z.string().nullish()
})
export const stageResult = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('recorded'),
    session: coordinator,
    docWatch: docWatchSnapshot.optional(),
    stale: z.boolean().optional(),
    ackFailed: z.boolean().optional()
  }),
  z.object({ outcome: z.enum(['chatRequired', 'coordinatorChanged', 'unconfirmed']) }),
  z.object({ outcome: z.literal('sendFailed'), reason: z.string() })
])

export function stageCoordinator(result: z.infer<typeof stageResult>, t: Translate) {
  switch (result.outcome) {
    case 'recorded':
      return result.session
    case 'chatRequired':
      throw new Error(
        t(
          'workBoard.stages.chatRequired',
          'Choose a native chat as the coordinator to run a stage.'
        )
      )
    case 'coordinatorChanged':
      throw new Error(
        t('workBoard.stages.coordinatorChanged', 'The coordinator changed. Run the stage again.')
      )
    case 'unconfirmed':
      throw new Error(
        t(
          'workBoard.stages.unconfirmed',
          'Delivery is unconfirmed. Check the coordinator chat before retrying.'
        )
      )
    case 'sendFailed':
      throw new Error(
        [t('workBoard.stages.sendFailed', 'The stage instruction was not sent.'), result.reason]
          .filter(Boolean)
          .join(' ')
      )
  }
}
