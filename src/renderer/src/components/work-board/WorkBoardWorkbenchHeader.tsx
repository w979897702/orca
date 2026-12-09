import { ArrowRight, ArrowUpRight, MoreHorizontal, PanelRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import type { Item } from './work-board-rpc'
import { WorkBoardCommandStatus } from './WorkBoardCommandStatus'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { useBoardLabels } from './work-board-labels'
import { Action } from './work-board-actions'

export function WorkBoardWorkbenchHeader({
  item,
  prs,
  session,
  details,
  toggleDetails,
  openWorkspace,
  canCreate,
  linked,
  confirmDone,
  onDelete,
  nextDecision,
  otherDecisions
}: {
  item: Item
  prs: WorkPrStatuses
  session?: WorkBoardSession
  details: boolean
  toggleDetails: () => void
  openWorkspace: () => Promise<void>
  canCreate: boolean
  linked: () => Promise<void>
  confirmDone: () => Promise<void>
  onDelete: () => void
  nextDecision: () => void
  otherDecisions: number
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const status = item.display?.status ?? item.status
  const newSessionLabel = t('workBoard.native.newLinkedSession', 'New linked session')
  const detailsLabel = t('workBoard.native.details', 'Details')
  const workspaceLabel = t('workBoard.native.openInWorkspace', 'Open in workspace')
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <WorkBoardCommandStatus item={item} prs={prs} />
        <span
          title={
            item.waiting ? t('workBoard.native.waitingReply', 'Awaiting reply') : statuses[status]
          }
          className="shrink-0 font-mono text-2xs text-muted-foreground"
        >
          {item.identifier}
        </span>
        <h1 className="min-w-0 text-sm font-semibold" title={item.title}>
          <span className="block truncate">{item.title}</span>
        </h1>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {otherDecisions > 0 && (
          <Button size="xs" variant="outline" onClick={nextDecision}>
            {t('workBoard.cockpit.nextDecision', 'Next decision ({{count}})', {
              count: otherDecisions
            })}{' '}
            <ArrowRight />
          </Button>
        )}
        <Button
          size="sm"
          variant={details ? 'secondary' : 'ghost'}
          aria-label={detailsLabel}
          title={detailsLabel}
          aria-pressed={details}
          onClick={() => toggleDetails()}
        >
          <PanelRight />
          <span className="max-sm:hidden">{detailsLabel}</span>
        </Button>
        {session && (
          <Action size="sm" variant="ghost" run={openWorkspace} title={workspaceLabel}>
            <span className="max-sm:hidden">{workspaceLabel}</span>
            <ArrowUpRight />
          </Action>
        )}
        {status !== 'done' && status !== 'canceled' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('workBoard.native.more', 'More actions')}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {['in_review', 'pending'].includes(status) && (
                <DropdownMenuItem
                  onSelect={() => {
                    void confirmDone().catch((e) => toast.error(String(e)))
                  }}
                >
                  {t('workBoard.native.confirmDone', 'Confirm completion')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={!canCreate}
                onSelect={() => {
                  void linked().catch((e) => toast.error(String(e)))
                }}
              >
                {newSessionLabel}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onDelete()}>
                {t('workBoard.native.deleteWork', 'Delete Work')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  )
}
