import type { WorkStageActions } from './use-work-stage-actions'
import { WorkBoardTrackingMenu } from './WorkBoardTrackingMenu'
import { trackBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Check, ChevronDown, ChevronRight, Loader2, Play, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { WorkBoardStagePanel, type StagePanelContext } from './WorkBoardStagePanel'
import { workStageLabels, trackSuggestion } from './work-stage-labels'
import {
  mainTrackStages,
  stageRunHint,
  trackingTrackStages,
  hasTrackingProgress,
  isTrackingTrackSkipped,
  isTrackingTrackStage,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'

export function WorkBoardStageStrip({
  item,
  stageActions,
  target,
  consumeStage,
  takeFirstStageRequest,
  refresh,
  ...context
}: StagePanelContext & {
  stageActions: WorkStageActions
  item: Item
  target?: { workId: string; stage: WorkflowStageId }
  consumeStage: () => void
  takeFirstStageRequest: () => boolean
  refresh: () => Promise<void>
}) {
  const { readOnly, disabled, pending, setPending, setPilot, pilotLabel } = stageActions
  const t = useTranslate()
  const labels = workStageLabels(t, item.workflowPreset)
  const statuses = {
    idle: t('workBoard.stages.idle', 'Not started'),
    in_progress: t('workBoard.native.inProgress', 'In progress'),
    done: t('workBoard.native.done', 'Done'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  }
  const [selectedStage, setSelectedStage] = useState<WorkflowStageId | null>(null)
  const stages = mainTrackStages(item)
  const tracking = trackingTrackStages(item.workflowPreset)
  const standard = item.workflowPreset === 'standard'
  const skipped = isTrackingTrackSkipped(item.workflowStages)
  const [featureOpen, setFeatureOpen] = useState(
    () =>
      item.workflowPreset === 'release' ||
      stages.some((id) => item.workflowStages[id]?.status === 'in_progress')
  )
  const [trackingOpen, setTrackingOpen] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!target || target.workId !== item.id) {
      return
    }
    setSelectedStage(target.stage)
    consumeStage()
    const panel = strip.current
    requestAnimationFrame(() =>
      panel?.querySelector(`[data-stage="${target.stage}"]`)?.scrollIntoView({ block: 'nearest' })
    )
  }, [target, item.id, consumeStage])
  async function setTracking(status: 'idle' | 'skipped') {
    if (disabled) {
      return
    }
    try {
      for (const stage of tracking) {
        setPending(stage)
        await boardRpc('stage.set', {
          id: item.id,
          stage,
          status,
          ifStageUpdatedAt: item.workflowStages[stage]?.updatedAt ?? null
        })
      }
      trackBoardUsage('state')
      setTrackingOpen(status === 'idle')
      if (selectedStage && isTrackingTrackStage(selectedStage)) {
        setSelectedStage(null)
      }
    } catch (error) {
      toast.error(String(error))
    }
    await refresh().catch((error) => toast.error(String(error)))
    setPending(null)
  }
  function change(stage: WorkflowStageId, status?: WorkflowStageStatus) {
    return stageActions.change(stage, status, () => setSelectedStage(null))
  }
  const start = useEffectEvent(() => {
    if (takeFirstStageRequest()) {
      void change(stages[0])
    }
  })
  useEffect(() => {
    start()
  }, [])
  const complete = (ids: readonly WorkflowStageId[]) =>
    ids.filter((id) => ['done', 'skipped'].includes(item.workflowStages[id]?.status ?? 'idle'))
      .length
  const trackingExpanded =
    trackingOpen || (selectedStage !== null && isTrackingTrackStage(selectedStage))
  const allStages = standard && !skipped ? [...stages, ...tracking] : stages
  function renderTrack(ids: readonly WorkflowStageId[], isTracking = false) {
    const { next, run } = trackSuggestion(item, ids, selectedStage)
    const hint = stageRunHint(item, run, t)
    const hasSelection = selectedStage !== null && ids.includes(selectedStage)
    const open = isTracking ? trackingExpanded : hasSelection || featureOpen
    const setOpen = isTracking ? setTrackingOpen : setFeatureOpen
    const title = isTracking
      ? t('workBoard.stages.tracking', 'Tracking')
      : standard
        ? t('workBoard.stages.feature', 'Feature')
        : t('workBoard.stages.label', 'Workflow stages')
    const active = ids.filter((id) => item.workflowStages[id]?.status === 'in_progress')
    const completed = complete(ids)
    const summary = active.length
      ? active.map((id) => labels[id]).join(' + ')
      : isTracking &&
          !open &&
          item.deliveryScope === 'server' &&
          !hasTrackingProgress(item.workflowStages)
        ? t('workBoard.stages.serverSkip', 'Tracking skipped by default for server only')
        : next
          ? labels[next]
          : statuses.done
    const Chevron = open ? ChevronDown : ChevronRight
    return (
      <div data-work-track={isTracking ? 'tracking' : 'main'} className="min-w-0">
        <div className="relative flex min-w-0 items-center">
          <Button
            size="menu"
            variant="ghost-inset"
            data-work-track-heading=""
            aria-expanded={open}
            className="min-w-0 flex-1 justify-start"
            onClick={() => {
              setOpen(!open)
              if (hasSelection) {
                setSelectedStage(null)
              }
            }}
          >
            <span className="flex w-full min-w-0 items-center gap-1.5">
              <Chevron aria-hidden className="size-3" />
              <span className="font-semibold">{title}</span>
              <span
                title={summary}
                className="min-w-0 flex-1 truncate text-left font-normal text-muted-foreground"
              >
                {summary}
              </span>
              <span className="tabular-nums text-muted-foreground">
                {completed}/{ids.length}
              </span>
            </span>
            <progress aria-hidden max={ids.length} value={completed} />
          </Button>
          {isTracking && open && !readOnly && (
            <div className="absolute right-0">
              <WorkBoardTrackingMenu
                disabled={disabled}
                hasProgress={hasTrackingProgress(item.workflowStages)}
                onSkip={() => void setTracking('skipped')}
              />
            </div>
          )}
        </div>
        <div data-work-disclosure="" hidden={!open} inert={!open}>
          <div data-work-steps="" className="grid min-w-0 gap-0.5">
            {ids.map((stage, index) => {
              const status = item.workflowStages[stage]?.status ?? 'idle'
              return (
                <ContextMenu key={stage}>
                  <ContextMenuTrigger asChild disabled={disabled}>
                    <Button
                      size="menu"
                      variant={selectedStage === stage ? 'secondary' : 'ghost-inset'}
                      className="w-full min-w-0 justify-start"
                      disabled={!!pending}
                      aria-expanded={selectedStage === stage}
                      aria-controls={selectedStage === stage ? 'work-board-stage-panel' : undefined}
                      data-stage={stage}
                      data-status={status}
                      aria-label={`${index + 1}. ${labels[stage]} · ${statuses[status]}`}
                      onClick={() => {
                        if (selectedStage !== stage) {
                          trackBoardUsage('panel')
                        }
                        setSelectedStage(selectedStage === stage ? null : stage)
                      }}
                    >
                      <span aria-hidden data-work-step-icon="">
                        {pending === stage ? (
                          <Loader2 className="size-3 motion-safe:animate-spin" />
                        ) : status === 'done' ? (
                          <Check className="size-3 text-status-success" />
                        ) : status === 'in_progress' ? (
                          <Play className="size-3" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span
                        className={
                          status === 'skipped'
                            ? 'min-w-0 flex-1 truncate text-left text-muted-foreground line-through'
                            : 'min-w-0 flex-1 truncate text-left'
                        }
                      >
                        {labels[stage]}
                      </span>
                      {status !== 'idle' && status !== 'done' && (
                        <span className="text-2xs font-normal text-muted-foreground">
                          {statuses[status]}
                        </span>
                      )}
                    </Button>
                  </ContextMenuTrigger>
                  {!disabled && (
                    <ContextMenuContent>
                      {status !== 'done' && (
                        <ContextMenuItem onSelect={() => void change(stage, 'done')}>
                          {t('workBoard.stages.markDone', 'Mark as done')}
                        </ContextMenuItem>
                      )}
                      {status !== 'skipped' && (
                        <ContextMenuItem onSelect={() => void change(stage, 'skipped')}>
                          {t('workBoard.stages.skip', 'Skip this stage')}
                        </ContextMenuItem>
                      )}
                      {status !== 'idle' && (
                        <ContextMenuItem onSelect={() => void change(stage, 'idle')}>
                          {t('workBoard.stages.reset', 'Reset to not started')}
                        </ContextMenuItem>
                      )}
                    </ContextMenuContent>
                  )}
                </ContextMenu>
              )
            })}
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 py-1.5 empty:hidden">
              {!readOnly && run && (
                <Button
                  size="xs"
                  variant="outline"
                  className="max-w-full"
                  disabled={disabled || !!hint}
                  onClick={() => void change(run)}
                >
                  <Play />
                  <span className="truncate">
                    {t('workBoard.cockpit.run', 'Run: {{stage}}', {
                      stage: labels[run]
                    })}
                  </span>
                </Button>
              )}
              {!isTracking && item.workflowPreset !== 'release' && (
                <Select
                  disabled={disabled}
                  value={item.autoPilotUntil ?? 'off'}
                  onValueChange={(value) => void setPilot(value)}
                >
                  <SelectTrigger size="xs" aria-label={pilotLabel} className="max-w-full">
                    <Zap className="size-3" />
                    <SelectValue>{pilotLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    <SelectItem value="off">
                      {t('workBoard.native.crossReviewOff', 'Off')}
                    </SelectItem>
                    {stages.map((id) => (
                      <SelectItem key={id} value={id}>
                        {labels[id]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {!readOnly && hint && <p className="w-full text-xs text-muted-foreground">{hint}</p>}
            </div>
          </div>
        </div>
      </div>
    )
  }
  const visible =
    selectedStage &&
    (stages.includes(selectedStage) ||
      (standard && !skipped && isTrackingTrackStage(selectedStage)))
  return (
    <>
      <h3 data-work-caption="">
        {t('workFirst.progressLabel', 'Stage progress')}
        <span className="tabular-nums">
          {complete(allStages)}/{allStages.length} {statuses.done}
        </span>
      </h3>
      <div
        data-work-card="progress"
        data-work-tracking-actions={
          (standard && !skipped && trackingExpanded && !readOnly) || undefined
        }
        ref={strip}
        role="group"
        aria-label={t('workBoard.stages.label', 'Workflow stages')}
        className="flex min-w-0 flex-col gap-1"
      >
        {renderTrack(stages)}
        {standard &&
          (skipped ? (
            <div className="flex min-h-8 items-center justify-between gap-2 px-2 text-xs text-muted-foreground">
              {t('workBoard.stages.trackingSkipped', 'Tracking skipped')}
              {!readOnly && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => void setTracking('idle')}
                >
                  {t('workBoard.stages.restore', 'Restore')}
                </Button>
              )}
            </div>
          ) : (
            renderTrack(tracking, true)
          ))}
      </div>
      {visible && selectedStage && (
        <WorkBoardStagePanel
          {...context}
          item={item}
          readOnly={readOnly}
          refresh={refresh}
          stage={selectedStage}
          pending={!!pending}
          close={() => setSelectedStage(null)}
          change={(status) => void change(selectedStage, status)}
        />
      )}
    </>
  )
}
