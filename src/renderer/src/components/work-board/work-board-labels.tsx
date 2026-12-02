import { useTranslate } from '@/i18n/use-translate'
import type { MobileWorkBoardItem } from '../../../../shared/work-items/mobile-work-board'
export function useBoardLabels() {
  const t = useTranslate()

  const statuses = {
    todo: t('workBoard.native.toDo', 'To do'),
    in_progress: t('workBoard.native.inProgress', 'In progress'),
    in_review: t('workBoard.native.inReview', 'In review'),
    pending: t('workBoard.native.onHold', 'On hold'),
    done: t('workBoard.native.done', 'Done'),
    canceled: t('workBoard.native.canceled', 'Canceled')
  } satisfies Record<MobileWorkBoardItem['status'], string>
  const priorities = {
    none: t('workBoard.native.noPriority', 'No priority'),
    low: t('workBoard.native.low', 'Low'),
    medium: t('workBoard.native.medium', 'Medium'),
    high: t('workBoard.native.high', 'High'),
    urgent: t('workBoard.native.urgent', 'Urgent')
  } satisfies Record<MobileWorkBoardItem['priority'], string>
  return { statuses, priorities }
}

export const statusColors = {
  todo: 'bg-callout-important',
  in_progress: 'bg-status-success',
  in_review: 'bg-status-warning',
  pending: 'bg-muted-foreground',
  done: 'bg-callout-note',
  canceled: 'bg-muted-foreground'
}
