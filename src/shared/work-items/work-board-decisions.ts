import type { MobileWorkBoardItem } from './mobile-work-board'
import { workPrStatus, workPrUrls, type WorkPrStatuses } from './pr-status'

export const workPriorityRank = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 }

type DecisionItem = Pick<
  MobileWorkBoardItem,
  'status' | 'running' | 'waiting' | 'waitingPrompts' | 'hasPendingQuestions'
> & {
  display?: {
    status: MobileWorkBoardItem['status']
    runningCount?: number
    pendingQuestionThreadIds?: string[]
  }
}
export function needsReply(item: DecisionItem) {
  return !!(
    item.waitingPrompts?.length ||
    item.waiting ||
    item.hasPendingQuestions ||
    item.display?.pendingQuestionThreadIds?.length
  )
}

export function workBoardGroup(
  item: DecisionItem & Parameters<typeof workPrUrls>[0],
  prs?: WorkPrStatuses
) {
  const status = item.display?.status ?? item.status
  if (status === 'done' || status === 'canceled') {
    return status
  }
  if (needsReply(item)) {
    return 'in_review'
  }
  if (item.running || item.display?.runningCount) {
    return 'in_progress'
  }
  if (prs && workPrUrls(item).some((url) => workPrStatus(url, prs)?.needsAttention)) {
    return 'in_review'
  }
  return status
}

export function needsWorkDecision(item: DecisionItem): boolean {
  return workBoardGroup(item) === 'in_review'
}
