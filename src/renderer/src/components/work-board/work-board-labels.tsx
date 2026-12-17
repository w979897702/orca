import { useTranslate } from '@/i18n/use-translate'
import type { MobileWorkBoardItem } from '../../../../shared/work-items/mobile-work-board'
import type { WorkflowPreset, CrossReviewMode } from '../../../../shared/work-items/workflow-preset'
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
  const presets = {
    standard: t('workBoard.native.presetStandard', 'Standard request'),
    release: t('workBoard.native.presetRelease', 'Release management'),
    quick_fix: t('workBoard.native.presetQuickFix', 'Quick fix')
  } satisfies Record<WorkflowPreset, string>
  const reviews = {
    auto: t('workBoard.native.crossReviewAuto', 'As needed (≥500 lines)'),
    required: t('workBoard.native.crossReviewRequired', 'Required'),
    off: t('workBoard.native.crossReviewOff', 'Off')
  } satisfies Record<CrossReviewMode, string>
  const scopes = {
    client: t('workBoard.native.scopeClient', 'Client only'),
    fullstack: t('workBoard.native.scopeFullstack', 'Client + server'),
    server: t('workBoard.native.scopeServer', 'Server only'),
    custom: t('workBoard.native.scopeCustom', 'Selected repos')
  }
  return { statuses, priorities, presets, reviews, scopes }
}

export const statusColors = {
  todo: 'bg-callout-important',
  in_progress: 'bg-status-success',
  in_review: 'bg-status-warning',
  pending: 'bg-muted-foreground',
  done: 'bg-callout-note',
  canceled: 'bg-muted-foreground'
}
