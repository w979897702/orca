import { cockpitShortcutTitle } from './use-cockpit-shortcuts'
import { useWorkVersionLabel } from './work-board-release-calendar'
import { trackBoardUsage, withBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { ArrowRight, ArrowUpRight, MoreHorizontal, PanelRight } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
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
  readOnly,
  openWorkspace,
  onStartCoordinator,
  confirmDone,
  blockerCount,
  openDelivery,
  onDelete,
  detailsRef,
  nextDecision,
  otherDecisions
}: {
  item: Item
  prs: WorkPrStatuses
  session?: WorkBoardSession
  details: boolean
  readOnly: boolean
  toggleDetails: () => void
  onStartCoordinator?: (key: string) => Promise<void>
  openWorkspace: () => Promise<void>
  blockerCount: number
  openDelivery: () => void
  confirmDone: () => Promise<void>
  onDelete: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
  nextDecision: () => void
  otherDecisions: number
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const groupName = useWorkVersionLabel(item.groupName)
  const status = item.display?.status ?? item.status
  const nextLabel = t('workBoard.cockpit.nextDecision', 'Next decision ({{count}})', {
    count: otherDecisions
  })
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
        {groupName && (
          <Badge variant="compactOutline" title={groupName} className="max-w-36">
            <span className="truncate">{groupName}</span>
          </Badge>
        )}
        <h1 className="min-w-0 text-sm font-semibold" title={item.title}>
          <span className="block truncate">{item.title}</span>
        </h1>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {!readOnly &&
          status === 'in_review' &&
          (blockerCount ? (
            <Button size="xs" variant="outline" onClick={withBoardUsage('detail', openDelivery)}>
              {t('workBoard.finish.check', 'Delivery check · {{count}} pending', {
                count: blockerCount
              })}
            </Button>
          ) : (
            <Action size="xs" variant="default" run={confirmDone}>
              {t('workBoard.native.confirmDone', 'Confirm completion')}
            </Action>
          ))}
        {otherDecisions > 0 && (
          <Button
            size="xs"
            variant="outline"
            title={cockpitShortcutTitle(nextLabel, 'KeyJ')}
            onClick={() => {
              trackBoardUsage('next')
              nextDecision?.()
            }}
          >
            {nextLabel} <ArrowRight />
          </Button>
        )}
        <Button
          size="sm"
          variant={details ? 'secondary' : 'ghost'}
          aria-label={detailsLabel}
          ref={detailsRef}
          title={cockpitShortcutTitle(detailsLabel, 'KeyD')}
          aria-pressed={details}
          onClick={withBoardUsage('detail', toggleDetails)}
        >
          <PanelRight />
          <span className="max-sm:hidden">{detailsLabel}</span>
        </Button>
        {onStartCoordinator && (
          <Action
            size="sm"
            run={async () => {
              const { key } = await boardRpc('openCoordinator', {
                id: item.id,
                presentation: 'background'
              })
              trackBoardUsage('coordinator')
              await onStartCoordinator(key)
            }}
          >
            {t('workBoard.native.startCoordinator', 'Start coordinator')}
          </Action>
        )}
        {session && (
          <Action size="sm" variant="ghost" run={openWorkspace} title={workspaceLabel}>
            <span className="max-sm:hidden">{workspaceLabel}</span>
            <ArrowUpRight />
          </Action>
        )}
        {!readOnly && status !== 'done' && status !== 'canceled' && (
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
