import type { MobileWorkBoardItem } from './mobile-work-board'

export const workPriorityRank = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 }

export function needsWorkDecision(
  item: Pick<MobileWorkBoardItem, 'status' | 'waiting'> & {
    display?: { status: MobileWorkBoardItem['status'] }
  }
): boolean {
  const status = item.display?.status ?? item.status
  return (
    status !== 'done' && status !== 'canceled' && (item.waiting === true || status === 'in_review')
  )
}
