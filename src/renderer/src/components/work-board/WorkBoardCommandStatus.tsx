import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { useAppStore } from '@/store'
import { hasWorkUnread } from './work-board-unread'
import { commandIndicator } from './work-board-command-items'
import type { Item } from './work-board-rpc'

export function WorkBoardCommandStatus({ item, prs }: { item: Item; prs: WorkPrStatuses }) {
  const unread = useAppStore((state) => hasWorkUnread(state, item))
  const indicator = commandIndicator(item, prs, unread)
  if (indicator === 'attention') {
    return <span className="size-1.5 shrink-0 rounded-full bg-unread" />
  }
  if (indicator === 'working') {
    return <AgentWorkingSpinner className="size-2.5 shrink-0" />
  }
  return null
}
