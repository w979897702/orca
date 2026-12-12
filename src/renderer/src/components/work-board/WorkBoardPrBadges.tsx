import { trackBoardUsage, type Item } from './work-board-rpc'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import {
  buildPrActionInstruction,
  type WorkPrStatus
} from '../../../../shared/work-items/pr-status'
import { Action } from './work-board-actions'
import { sendWorkCoordinatorInstruction } from './work-board-session'

export function WorkBoardPrBadges({ item, pr }: { item: Item; pr: WorkPrStatus }) {
  const t = useTranslate()
  if (pr.error) {
    return (
      <span role="status" className="break-words text-destructive">
        {pr.error}
      </span>
    )
  }
  const actionable =
    !item.prDiscovery?.urls.includes(pr.url) &&
    pr.state === 'OPEN' &&
    !['done', 'canceled'].includes(item.status)
  return (
    <div className="flex flex-wrap items-center gap-1">
      {pr.state === 'OPEN' && pr.ciState === 'none' && pr.reviewState === 'pending' && (
        <Badge variant="compactOutline">
          {t('auto.components.github.PRFilterSections.d78b60b5c2', 'Open')}
        </Badge>
      )}
      {pr.ciState === 'passing' && (
        <Badge variant="success">{t('workBoard.sentinel.ciPassing', 'CI passed')}</Badge>
      )}
      {pr.ciState === 'pending' && (
        <Badge variant="medium">{t('workBoard.sentinel.ciPending', 'CI running')}</Badge>
      )}
      {pr.ciState === 'failing' && (
        <Badge variant="urgent" title={pr.failedChecks.join('\n')}>
          {t('workBoard.sentinel.failedCount', 'CI failed ({{count}})', {
            count: pr.failedChecks.length
          })}
        </Badge>
      )}
      {pr.state === 'MERGED' ? (
        <Badge variant="merged">{t('workBoard.sentinel.merged', 'Merged')}</Badge>
      ) : pr.reviewState === 'approved' ? (
        <Badge variant="success">{t('workBoard.sentinel.approved', 'Approved')}</Badge>
      ) : (
        pr.reviewState === 'changes_requested' && (
          <Badge variant="warning">{t('workBoard.sentinel.changes', 'Changes requested')}</Badge>
        )
      )}
      {actionable && pr.ciState === 'failing' && (
        <Action
          size="xs"
          run={() =>
            sendWorkCoordinatorInstruction(
              item.id,
              buildPrActionInstruction(item, pr, 'fix_ci')
            ).then(() => trackBoardUsage('fixCi'))
          }
        >
          {t('workBoard.sentinel.fixCi', 'Dispatch CI fix')}
        </Action>
      )}
      {actionable && pr.reviewState === 'changes_requested' && (
        <Action
          size="xs"
          run={() =>
            sendWorkCoordinatorInstruction(
              item.id,
              buildPrActionInstruction(item, pr, 'address_review')
            ).then(() => trackBoardUsage('review'))
          }
        >
          {t('workBoard.sentinel.fixReview', 'Dispatch review fixes')}
        </Action>
      )}
    </div>
  )
}
