import * as z from 'zod'
import { mobileWorkBoardItem } from '../../../../src/shared/work-items/mobile-work-board'
export const coordinator = mobileWorkBoardItem.shape.coordinator.unwrap()
export const mutationResult = z.object({
  confirmation: z.array(z.string()).optional(),
  contextSyncWarning: z.string().nullish()
})
export const stageResult = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('recorded'), session: coordinator }),
  z.object({ outcome: z.enum(['chatRequired', 'coordinatorChanged', 'unconfirmed']) }),
  z.object({ outcome: z.literal('sendFailed'), reason: z.string() })
])
