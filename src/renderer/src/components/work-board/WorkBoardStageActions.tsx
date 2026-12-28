import { Check, Ellipsis, Play, RotateCw, SkipForward, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkflowStageStatus } from '../../../../shared/work-items/workflow-stages'

export function WorkBoardStageActions({
  status,
  pending,
  runDisabled,
  runLabel,
  change
}: {
  status: WorkflowStageStatus
  pending: boolean
  runDisabled: boolean
  runLabel?: string
  change: (status?: WorkflowStageStatus) => void
}) {
  const t = useTranslate()
  const active = status === 'in_progress'
  const rerun = active || status === 'done'
  const more = t('workBoard.native.more', 'More actions')
  return (
    <footer className="flex shrink-0 flex-wrap items-center gap-1.5">
      <Button
        size="xs"
        variant={active || runDisabled ? 'outline' : 'default'}
        disabled={pending || runDisabled}
        onClick={() => change()}
      >
        {rerun ? <RotateCw /> : <Play />}
        {rerun
          ? t('workBoard.panel.rerun', 'Run again')
          : (runLabel ?? t('workBoard.stages.run', 'Run this stage'))}
      </Button>
      {status !== 'done' && (
        <Button
          size="xs"
          variant={active ? 'default' : 'outline'}
          disabled={pending}
          onClick={() => change('done')}
        >
          <Check />
          {t('workBoard.stages.markDone', 'Mark as done')}
        </Button>
      )}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" disabled={pending} aria-label={more}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {more}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent data-work-popup="" align="end">
          {status !== 'skipped' && (
            <DropdownMenuItem onSelect={() => change('skipped')}>
              <SkipForward />
              {t('workBoard.stages.skip', 'Skip this stage')}
            </DropdownMenuItem>
          )}
          {status !== 'idle' && (
            <DropdownMenuItem onSelect={() => change('idle')}>
              <Undo2 />
              {t('workBoard.stages.reset', 'Reset to not started')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </footer>
  )
}
