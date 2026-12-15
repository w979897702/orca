import type { MobileWorkBoardItem } from './mobile-work-board'

export const workPriorityRank = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 }

type DecisionItem = Pick<
  MobileWorkBoardItem,
  'status' | 'waiting' | 'waitingPrompts' | 'hasPendingQuestions'
> & {
  display?: { status: MobileWorkBoardItem['status']; pendingQuestionThreadIds?: string[] }
}
export function needsReply(item: DecisionItem) {
  return !!(
    item.waitingPrompts?.length ||
    item.waiting ||
    item.hasPendingQuestions ||
    item.display?.pendingQuestionThreadIds?.length
  )
}
export function needsWorkDecision(item: DecisionItem): boolean {
  const status = item.display?.status ?? item.status
  return status !== 'done' && status !== 'canceled' && (status === 'in_review' || needsReply(item))
}
