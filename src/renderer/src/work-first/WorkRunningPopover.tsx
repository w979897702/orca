import { useState, useContext } from 'react'
import { AgentWorkingSpinner } from '@/components/agent/status/AgentWorkingSpinner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import {
  useReleaseEnabled,
  WorkVersions
} from '@/components/work-board/work-board-release-calendar'
import type { Item } from '@/components/work-board/work-board-rpc'
import type { useCockpitSession } from '@/components/work-board/use-cockpit-session'
import {
  workSessionKey,
  type WorkBoardSession
} from '../../../shared/work-items/work-board-session'
import { workVersionLabel } from '../../../shared/work-items/release-calendar'

export function WorkRunningPopover({
  items,
  focusSession,
  select
}: {
  items: Item[]
  focusSession: ReturnType<typeof useCockpitSession>['focusSession']
  select: (id: string) => void
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const releaseEnabled = useReleaseEnabled()
  const versions = useContext(WorkVersions)
  const rows: { item: Item; session?: WorkBoardSession }[] = []
  for (const item of items) {
    if (['done', 'canceled'].includes(item.display?.status ?? item.status)) {
      continue
    }
    const live = item.orcaSessions?.filter((s) => s.running)
    if (live?.length) {
      for (const session of live) {
        rows.push({ item, session })
      }
    } else if (item.display?.runningCount) {
      rows.push({ item })
    }
  }
  if (!rows.length) {
    return null
  }
  const title = t('workFirst.runningCount', 'Running ({{count}})', { count: rows.length })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="xs-tight"
          variant="ghost"
          title={title}
          aria-label={title}
          data-work-running=""
          className="shrink-0"
        >
          <AgentWorkingSpinner size={12} />
          <span className="truncate text-left tabular-nums">{title}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent data-work-popup="" align="start" tone="menu" className="w-80">
        <div className="scrollbar-sleek max-h-96 overflow-auto">
          <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{title}</h3>
          {rows.map(({ item, session }) => {
            const key = session && workSessionKey(session)
            const role =
              key && key === item.orcaCoordinator
                ? t('workBoard.native.coordinator', 'Coordinator')
                : session?.dispatchId
                  ? t('workFirst.worker', 'Worker')
                  : session?.worktreeId.split(/[\\/]/).at(-1)
            return (
              <Button
                variant="ghost"
                size="menu"
                className="h-auto w-full justify-start text-left"
                key={JSON.stringify([item.id, session?.worktreeId, key])}
                onClick={() => {
                  setOpen(false)
                  if (key) {
                    focusSession(item.id, key, session)
                  } else {
                    select(item.id)
                  }
                }}
              >
                <AgentWorkingSpinner size={12} />
                <span className="grid min-w-0 flex-1 py-1">
                  <span className="truncate" title={item.title}>
                    {session?.title || item.title}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[
                      item.identifier,
                      releaseEnabled && workVersionLabel(item.groupName, versions),
                      role,
                      session?.agent
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
