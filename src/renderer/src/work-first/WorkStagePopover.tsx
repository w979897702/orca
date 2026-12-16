import { useState, type ReactElement } from 'react'
import { Check, PanelRight, Play, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { workStageLabels } from '@/components/work-board/work-stage-labels'
import type { Item } from '@/components/work-board/work-board-rpc'
import type { WorkStageActions } from '@/components/work-board/use-work-stage-actions'
import { mainTrackStages, type WorkflowStageId } from '../../../shared/work-items/workflow-stages'

export function WorkStagePopover({
  item,
  stage,
  stageActions,
  openStage,
  children
}: {
  item: Item
  stage: WorkflowStageId
  stageActions: WorkStageActions
  openStage: () => void
  children: ReactElement
}) {
  const [open, setOpen] = useState(false)
  const t = useTranslate()
  if (item.directDirectory) {
    return children
  }
  const { readOnly, disabled, change, setPilot, pilotLabel } = stageActions
  const label = workStageLabels(t, item.workflowPreset)[stage]
  const status = item.workflowStages[stage]?.status
  const finished = status === 'done' || status === 'skipped'
  const last = mainTrackStages(item.workflowPreset, item.workflowStages).at(-1)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        onOpenAutoFocus={(e) => e.preventDefault()}
        tone="menu"
        className="w-64"
      >
        <div className="grid gap-1">
          <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{label}</h3>
          {!readOnly && (
            <>
              <Button
                size="menu"
                variant="ghost"
                disabled={finished || disabled}
                onClick={() => void change(stage, undefined, () => setOpen(false))}
              >
                <Play />
                {t('workBoard.cockpit.run', 'Run: {{stage}}', { stage: label })}
              </Button>
              <Button
                size="menu"
                variant="ghost"
                disabled={finished || disabled}
                onClick={() => {
                  setOpen(false)
                  void change(stage, 'done')
                }}
              >
                <Check />
                {t('workFirst.finishStage', 'Mark current stage as done')}
              </Button>
              <Button
                size="menu"
                variant="ghost"
                aria-pressed={!!item.autoPilotUntil}
                disabled={disabled || !last}
                onClick={() => void setPilot(item.autoPilotUntil ? 'off' : last!)}
              >
                <Zap />
                {pilotLabel}
              </Button>
            </>
          )}
          <Button
            size="menu"
            variant="ghost"
            onClick={() => {
              setOpen(false)
              openStage()
            }}
          >
            <PanelRight />
            {t('workFirst.openStages', 'Open full stage panel')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
