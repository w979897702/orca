import { useTranslate } from '@/i18n/use-translate'
import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { useWorkUnread } from './work-board-unread'
import { commandIndicator } from './work-board-command-items'
import type { Item } from './work-board-rpc'

export function WorkBoardCommandStatus({ item, prs }: { item: Item; prs: WorkPrStatuses }) {
  const t = useTranslate()
  const unread = useWorkUnread(item, !item.display?.runningCount)
  const indicator = commandIndicator(item, prs, unread)
  if (indicator === 'attention') {
    return <span className="size-1.5 shrink-0 rounded-full bg-unread" />
  }
  if (indicator === 'working') {
    return (
      <>
        <AgentWorkingSpinner size={12} />
        <span className="sr-only">{t('workBoard.finish.running', 'Session running')}</span>
      </>
    )
  }
  return null
}
