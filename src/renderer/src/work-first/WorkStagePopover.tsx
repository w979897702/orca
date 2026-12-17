import { useState, type ReactElement } from 'react'
import { Check, PanelRight, Play, RotateCw, SkipForward, Undo2, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { workStageLabels } from '@/components/work-board/work-stage-labels'
import type { Item } from '@/components/work-board/work-board-rpc'
import type { WorkStageActions } from '@/components/work-board/use-work-stage-actions'
import {
  hasTrackingProgress,
  isTrackingTrackSkipped,
  mainTrackStages,
  nextWorkStage,
  trackingTrackStages,
  type WorkflowStageId
} from '../../../shared/work-items/workflow-stages'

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
  const { readOnly, disabled, change, setPilot, pilotLabel } = stageActions
  const { workflowPreset, workflowStages, deliveryScope } = item
  const labels = workStageLabels(t, workflowPreset)
  const main = mainTrackStages(workflowPreset, workflowStages)
  const tracking =
    deliveryScope === 'server' ||
    (deliveryScope === 'custom' && !hasTrackingProgress(workflowStages)) ||
    isTrackingTrackSkipped(workflowStages)
      ? []
      : trackingTrackStages(workflowPreset)
  const dual = tracking.length > 0
  const release = workflowPreset === 'release'
  const rows = release ? main : tracking
  const last = main.at(-1)
  // 顶栏可能指向最近启动的埋点阶段，功能区始终操作主轨。
  const current =
    !dual || main.includes(stage)
      ? stage
      : (main.find((id) => workflowStages[id]?.status === 'in_progress') ??
        nextWorkStage(item, main)?.next ??
        last ??
        stage)
  const label = labels[current]
  const status = workflowStages[current]?.status
  const finished = status === 'done' || status === 'skipped'
  function heading(title: string, ids: readonly WorkflowStageId[]) {
    const completed = ids.filter((id) => {
      const state = workflowStages[id]?.status
      return state === 'done' || state === 'skipped'
    }).length
    return (
      <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground tabular-nums">
        {title} · {completed}/{ids.length}
      </h3>
    )
  }
  const align = dual || release ? 'min-w-0 justify-start' : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        data-work-popup=""
        align="end"
        tone="menu"
        onInteractOutside={(event) => {
          // 重置确认框通过 Portal 挂载，确认后仍留在当前阶段列表。
          if (
            release &&
            event.target instanceof Element &&
            event.target.closest('[role="dialog"][data-size="confirm"]')
          ) {
            event.preventDefault()
          }
        }}
        className={dual || release ? 'w-72' : 'w-64'}
      >
        <div className="grid gap-1">
          {release ? (
            heading(t('workBoard.native.presetRelease', 'Release management'), main)
          ) : dual ? (
            heading(t('workBoard.stages.feature', 'Feature'), main)
          ) : (
            <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{label}</h3>
          )}
          {dual && readOnly && <span className="px-2 py-1 text-xs">{label}</span>}
          {!readOnly && !release && (
            <>
              <Button
                size="menu"
                variant="ghost"
                className={align}
                disabled={finished || disabled}
                onClick={() => void change(current, undefined, () => setOpen(false))}
              >
                <Play />
                <span className="truncate">
                  {t('workBoard.cockpit.run', 'Run: {{stage}}', { stage: label })}
                </span>
              </Button>
              <Button
                size="menu"
                variant="ghost"
                className={align}
                disabled={finished || disabled}
                onClick={() => {
                  setOpen(false)
                  void change(current, 'done')
                }}
              >
                <Check />
                <span className="truncate">
                  {t('workFirst.finishStage', 'Mark current stage as done')}
                </span>
              </Button>
            </>
          )}
          {!!rows.length && (
            <>
              {dual && (
                <>
                  <Separator />
                  {heading(t('workBoard.stages.tracking', 'Tracking'), tracking)}
                </>
              )}
              {rows.map((id) => {
                const state = workflowStages[id]?.status
                const done = state === 'done'
                const Icon = done
                  ? Check
                  : state === 'skipped'
                    ? SkipForward
                    : state === 'in_progress'
                      ? RotateCw
                      : Play
                const action = done
                  ? t('workBoard.stages.reset', 'Reset to not started')
                  : t('workBoard.stages.markDone', 'Mark as done')
                const run =
                  done || state === 'in_progress'
                    ? `${t('workBoard.panel.rerun', 'Run again')} · ${labels[id]}`
                    : t('workBoard.cockpit.run', 'Run: {{stage}}', { stage: labels[id] })
                return (
                  <div key={id} className="flex min-w-0 items-center gap-1">
                    <Button
                      size="menu"
                      variant="ghost"
                      className="min-w-0 flex-1 justify-start"
                      aria-label={run}
                      disabled={disabled}
                      onClick={() => void change(id, undefined, () => setOpen(false))}
                    >
                      <Icon className={done ? 'text-muted-foreground' : undefined} />
                      <span className="truncate">{labels[id]}</span>
                    </Button>
                    {!readOnly && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${action} · ${labels[id]}`}
                            disabled={disabled}
                            onClick={(event) => {
                              event.stopPropagation()
                              void change(id, done ? 'idle' : 'done')
                            }}
                          >
                            {done ? <Undo2 /> : <Check />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{action}</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                )
              })}
              <Separator />
            </>
          )}
          {!readOnly && !release && (
            <Button
              size="menu"
              variant="ghost"
              className={align}
              aria-pressed={!!item.autoPilotUntil}
              disabled={disabled || !last}
              onClick={() => void setPilot(item.autoPilotUntil ? 'off' : last!)}
            >
              <Zap />
              <span className="truncate">{pilotLabel}</span>
            </Button>
          )}
          <Button
            size="menu"
            variant="ghost"
            className={align}
            onClick={() => {
              setOpen(false)
              openStage()
            }}
          >
            <PanelRight />
            <span className="truncate">{t('workFirst.openStages', 'Open full stage panel')}</span>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
