import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { commandNeedsDecision } from './work-board-command-items'
import type { Item } from './work-board-rpc'

export function WorkBoardCommandStatus({ item, prs }: { item: Item; prs: WorkPrStatuses }) {
  if (commandNeedsDecision(item, prs)) {
    return <span className="size-1.5 shrink-0 rounded-full bg-unread" />
  }
  if ((item.display?.status ?? item.status) === 'in_progress') {
    return <AgentWorkingSpinner className="size-2.5 shrink-0" />
  }
  return null
}
