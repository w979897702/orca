import { ArrowUpRight, MoreHorizontal, PanelRight, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import type { Item, Choice } from './work-board-rpc'
import { workSessionKey } from './work-board-session'
import { statusColors, useBoardLabels } from './work-board-labels'
import { workAgentName, type WorkActivity } from './WorkBoardCoordinator'
import { Action } from './work-board-actions'

export function WorkBoardWorkbenchHeader({
  item,
  agents,
  activity,
  session,
  selectSession,
  details,
  toggleDetails,
  openWorkspace,
  canCreate,
  linked,
  confirmDone,
  onDelete,
  dismiss
}: {
  item: Item
  agents: Choice[]
  activity?: WorkActivity
  session?: WorkBoardSession
  selectSession: (key?: string) => void
  details: boolean
  toggleDetails: () => void
  openWorkspace: () => Promise<void>
  canCreate: boolean
  linked: () => Promise<void>
  confirmDone: () => Promise<void>
  onDelete: () => void
  dismiss: () => void
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const status = item.display?.status ?? item.status
  const newSessionLabel = t('workBoard.native.newLinkedSession', 'New linked session')
  const sessions = [...(item.orcaSessions ?? [])].sort(
    (a, b) =>
      Number(workSessionKey(b) === item.orcaCoordinator) -
      Number(workSessionKey(a) === item.orcaCoordinator)
  )
  const detailsLabel = t('workBoard.native.details', 'Details')
  const workspaceLabel = t('workBoard.native.openInWorkspace', 'Open in workspace')
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
      <div className="flex min-w-0 max-w-full items-center gap-2 max-md:flex-1 md:max-w-[30%]">
        <span
          title={
            item.waiting ? t('workBoard.native.waitingReply', 'Awaiting reply') : statuses[status]
          }
          className={`size-2 shrink-0 rounded-full ${item.waiting ? 'bg-status-warning' : statusColors[status]}`}
        />
        <span className="shrink-0 font-mono text-2xs text-muted-foreground">{item.identifier}</span>
        <DialogTitle size="compact" className="min-w-0" title={item.title}>
          <span className="block truncate">{item.title}</span>
        </DialogTitle>
      </div>
      {!!sessions.length && (
        <nav
          aria-label={t('workBoard.native.sessions', 'Sessions')}
          className="scrollbar-sleek flex min-w-0 flex-1 gap-1 overflow-x-auto max-md:order-last max-md:basis-full"
        >
          {!item.orcaCoordinator && !['done', 'canceled'].includes(item.status) && (
            <Button
              size="xs"
              variant={!session ? 'secondary' : 'ghost'}
              aria-pressed={!session}
              onClick={() => selectSession(undefined)}
            >
              {t('workBoard.native.coordinator', 'Coordinator')}
            </Button>
          )}
          {sessions.map((s) => {
            const key = workSessionKey(s)
            const coordinator = key === item.orcaCoordinator
            const active = session && workSessionKey(session) === key
            const name = workAgentName(
              agents.find((a) => a.key === key)?.agent ??
                activity?.workers.find((w) => w.sessionId === s.sessionId && w.kind === s.kind)
                  ?.agent
            )
            return (
              <Button
                key={key}
                variant={active ? 'secondary' : 'ghost'}
                size="pill"
                className="max-w-48 shrink-0"
                title={s.title}
                aria-pressed={!!active}
                onClick={() => selectSession(key)}
              >
                {coordinator && (
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${item.waiting ? 'bg-status-warning' : 'bg-muted-foreground'}`}
                  />
                )}
                <span className="truncate">
                  {coordinator
                    ? [t('workBoard.native.coordinator', 'Coordinator'), name]
                        .filter(Boolean)
                        .join(' · ')
                    : [name, s.title].filter(Boolean).join(' · ')}
                </span>
              </Button>
            )
          })}
        </nav>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">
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
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('auto.components.ui.dialog.f26c4baeda', 'Close')}
          onClick={dismiss}
        >
          <X />
        </Button>
      </div>
    </header>
  )
}
