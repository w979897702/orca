import { Badge } from '@/components/ui/badge'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { WorkFinishBlocker } from '../../../../shared/work-items/work-finish-blockers'
import type { WorkflowPreset } from '../../../../shared/work-items/workflow-preset'
import { workStageLabels } from './work-stage-labels'

function blockerLabel(t: Translate, preset: WorkflowPreset, blocker: WorkFinishBlocker) {
  switch (blocker.kind) {
    case 'not_in_review':
      return t('workBoard.finish.notInReview', 'Not in review')
    case 'running':
      return t('workBoard.finish.running', 'Session running')
    case 'waiting_reply':
      return t('workBoard.native.waitingReply', 'Awaiting reply')
    case 'todo':
      return t('workBoard.finish.todos', 'Open to-dos or drafts ({{count}})', {
        count: blocker.count
      })
    case 'risks':
      return t('workBoard.finish.risks', 'Unresolved risks ({{count}})', { count: blocker.count })
    case 'tracking':
    case 'main_stage': {
      const labels = workStageLabels(t, preset)
      const stages = blocker.stages.map((id) => labels[id]).join(' · ')
      return blocker.kind === 'tracking'
        ? t('workBoard.finish.tracking', 'Tracking incomplete: {{stages}}', { stages })
        : t('workBoard.finish.stages', 'Incomplete: {{stages}}', { stages })
    }
    case 'review_pending':
      return t('workBoard.finish.review', 'Cross-review not passed')
    case 'pr_missing':
      return t('workBoard.finish.missing', 'No PR on delivery sheet')
    case 'pr_unknown':
      return t('workBoard.finish.unknown', 'PR status unavailable')
    case 'pr_unmerged':
      return t('workBoard.finish.unmerged', 'PR not merged')
    case 'pr_changes_requested':
      return t('workBoard.sentinel.reviewChanges', 'Review changes requested')
    case 'pr_ci_failing':
      return t('workBoard.sentinel.ciFailed', 'CI failed')
    case 'pr_ci_unverified':
      return t('workBoard.finish.ci', 'CI not verified')
  }
}

export function WorkBoardFinishCheck({
  blockers,
  preset,
  openTodos
}: {
  blockers: WorkFinishBlocker[]
  preset: WorkflowPreset
  openTodos?: () => void
}) {
  const t = useTranslate()
  if (!blockers.length) {
    return <Badge variant="success">{t('workBoard.finish.ready', 'Ready to complete')}</Badge>
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {blockers.map((blocker) => {
        const url = 'url' in blocker ? blocker.url : undefined
        const pr = url?.match(/\/pull\/(\d+)/)?.[1]
        const label = blockerLabel(t, preset, blocker)
        const key = url ? blocker.kind + url : blocker.kind
        if (blocker.kind === 'todo' && openTodos) {
          return (
            <Badge key={key} asChild variant="warning">
              <button
                type="button"
                className="cursor-pointer underline underline-offset-2"
                onClick={openTodos}
              >
                {label}
              </button>
            </Badge>
          )
        }
        return (
          <Badge
            key={key}
            variant="compactOutline"
            title={url}
            className="max-w-full whitespace-normal"
          >
            {pr && `#${pr} · `}
            {label}
          </Badge>
        )
      })}
    </div>
  )
}
