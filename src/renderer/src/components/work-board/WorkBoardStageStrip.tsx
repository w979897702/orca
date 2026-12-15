import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { WorkBoardTrackingMenu } from './WorkBoardTrackingMenu'
import { trackBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { useEffect, useEffectEvent, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Check, Loader2, Play, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { WorkBoardStagePanel, type StagePanelContext } from './WorkBoardStagePanel'
import { useAppStore } from '@/store'
import { requestNativeChatComposerFocus } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { loadWorkChatSender, workChatTab, workSessionKey } from './work-board-session'
import { workStageLabels, nextWorkStage, stageConfirmation } from './work-stage-labels'
import {
  mainTrackStages,
  trackingTrackStages,
  hasTrackingProgress,
  isTrackingTrackSkipped,
  isTrackingTrackStage,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'

async function runWorkStage(
  item: Item,
  stage: WorkflowStageId,
  t: Translate,
  selectChat: StagePanelContext['selectChat'],
  refresh: () => Promise<void>
) {
  let context = await boardRpc('get', { id: item.id })
  const bound = context.item.orcaSessions?.find(
    (s) => workSessionKey(s) === context.item.orcaCoordinator
  )
  const { key, session } = bound
    ? { key: workSessionKey(bound), session: bound }
    : await boardRpc('openCoordinator', { id: item.id, presentation: 'background' })
  if (session?.kind !== 'chat') {
    throw new Error(
      t('workBoard.stages.chatRequired', 'Choose a native chat as the coordinator to run a stage.')
    )
  }
  selectChat(key)
  if (!item.orcaSessions?.some((s) => workSessionKey(s) === key)) {
    await refresh()
  }
  if (!bound) {
    context = await boardRpc('get', { id: item.id })
  }
  const { item: current } = context
  if (current.orcaCoordinator !== key) {
    throw new Error(
      t('workBoard.stages.coordinatorChanged', 'The coordinator changed. Run the stage again.')
    )
  }
  const sendMessage = await loadWorkChatSender()
  const previous = current.workflowStages[stage]
  const started = await boardRpc('stage.set', {
    id: item.id,
    stage,
    status: 'in_progress',
    incrementRunCount: true,
    ifStageUpdatedAt: item.workflowStages[stage]?.updatedAt ?? null
  })
  if (!started.stageInstruction) {
    throw new Error('未收到阶段指令，请检查任务中心服务版本。')
  }
  const outcome = await sendMessage(session.sessionId, started.stageInstruction)
  if (outcome === 'recorded') {
    return session
  }
  if (outcome === 'unconfirmed') {
    throw new Error(
      t(
        'workBoard.stages.unconfirmed',
        'Delivery is unconfirmed. Check the coordinator chat before retrying.'
      )
    )
  }
  try {
    await boardRpc('stage.set', {
      id: item.id,
      stage,
      status: previous?.status ?? 'idle',
      ifStageUpdatedAt: started.workflowStages[stage].updatedAt
    })
  } catch (error) {
    throw new Error(
      `${t('workBoard.stages.sendFailed', 'The stage instruction was not sent.')} ${String(error)}`
    )
  }
  throw new Error(t('workBoard.stages.sendFailed', 'The stage instruction was not sent.'))
}

export function WorkBoardStageStrip({
  item,
  takeFirstStageRequest,
  refresh,
  ...context
}: StagePanelContext & {
  item: Item
  takeFirstStageRequest: () => boolean
  refresh: () => Promise<void>
}) {
  const { workspace, selectChat } = context
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const labels = workStageLabels(t, item.workflowPreset)
  const statuses = {
    idle: t('workBoard.stages.idle', 'Not started'),
    in_progress: t('workBoard.native.inProgress', 'In progress'),
    done: t('workBoard.native.done', 'Done'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  }
  const [selectedStage, setSelectedStage] = useState<WorkflowStageId | null>(null)
  const [pending, setPending] = useState<WorkflowStageId | null>(null)
  const [savingPilot, setSavingPilot] = useState(false)
  const readOnly = !!workspace?.archivedAt || item.status === 'done' || item.status === 'canceled'
  const disabled = readOnly || !!pending
  const stages = mainTrackStages(item.workflowPreset, item.workflowStages)
  const tracking = trackingTrackStages(item.workflowPreset)
  const standard = item.workflowPreset === 'standard'
  const skipped = isTrackingTrackSkipped(item.workflowStages)
  const [expanded, setExpanded] = useState(false)
  const collapsed = skipped || (item.deliveryScope === 'server' && !expanded)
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
      setExpanded(false)
      if (selectedStage && isTrackingTrackStage(selectedStage)) {
        setSelectedStage(null)
      }
    } catch (error) {
      toast.error(String(error))
    }
    await refresh().catch((error) => toast.error(String(error)))
    setPending(null)
  }
  async function change(stage: WorkflowStageId, status?: WorkflowStageStatus) {
    if (disabled) {
      return
    }
    const previous = item.workflowStages[stage]?.status
    const reset = status === 'idle'
    if (reset || (!status && (previous === 'done' || previous === 'in_progress'))) {
      if (!(await confirm(stageConfirmation(t, labels[stage], reset)))) {
        return
      }
    }
    setPending(stage)
    const operation = status
      ? boardRpc('stage.set', {
          id: item.id,
          stage,
          status,
          ifStageUpdatedAt: item.workflowStages[stage]?.updatedAt ?? null
        })
      : runWorkStage(item, stage, t, selectChat, refresh).then((session) => {
          setSelectedStage(null)
          const tab = workChatTab(useAppStore.getState(), session)
          if (tab) {
            requestNativeChatComposerFocus(tab.id)
          }
        })
    await operation
      .then(() => trackBoardUsage(status ? 'state' : 'run'))
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : String(error))
      })
      .finally(async () => {
        await refresh()
        setPending(null)
      })
  }
  const start = useEffectEvent(() => {
    if (takeFirstStageRequest()) {
      void change(stages[0])
    }
  })
  useEffect(() => {
    start()
  }, [])
  const pilotLabel = item.autoPilotUntil
    ? t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: labels[item.autoPilotUntil] })
    : t('workBoard.pilot.off', 'Auto-pilot · Off')
  async function setPilot(value: string) {
    setSavingPilot(true)
    await boardRpc('autoPilot.set', {
      id: item.id,
      untilStage: value === 'off' ? null : value
    })
      .then(async (result) => {
        if (result.contextSyncWarning) {
          toast.warning(result.contextSyncWarning)
        }
        await refresh()
      })
      .catch((error) => toast.error(String(error)))
      .finally(() => setSavingPilot(false))
  }
  function renderTrack(ids: readonly WorkflowStageId[], isTracking = false) {
    const suggested = nextWorkStage(item, ids)
    return (
      <div className="flex min-w-max items-center gap-1.5">
        {standard && (
          <span className="min-w-8 text-2xs font-medium text-muted-foreground">
            {isTracking
              ? t('workBoard.stages.tracking', 'Tracking')
              : t('workBoard.stages.feature', 'Feature')}
          </span>
        )}
        {ids.map((stage, index) => {
          const status = item.workflowStages[stage]?.status ?? 'idle'
          return (
            <ContextMenu key={stage}>
              <ContextMenuTrigger asChild disabled={disabled}>
                <Button
                  size="pill"
                  variant="disclosure-pill"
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
                  {pending === stage ? (
                    <Loader2 aria-hidden className="size-3 motion-safe:animate-spin" />
                  ) : status === 'done' ? (
                    <Check aria-hidden className="size-3 text-status-success" />
                  ) : status === 'in_progress' ? (
                    <span aria-hidden className="size-1.5 rounded-full bg-callout-note" />
                  ) : (
                    <span aria-hidden className="text-2xs tabular-nums">
                      {index + 1}
                    </span>
                  )}
                  <span
                    className={
                      status === 'skipped' ? 'text-muted-foreground line-through' : undefined
                    }
                  >
                    {labels[stage]}
                  </span>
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
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {(standard || !selectedStage) && !readOnly && suggested && (
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => void change(suggested.next)}
            >
              <Play />
              {t('workBoard.cockpit.run', 'Run: {{stage}}', { stage: labels[suggested.next] })}
            </Button>
          )}
          {isTracking ? (
            !readOnly && (
              <WorkBoardTrackingMenu
                disabled={disabled}
                hasProgress={hasTrackingProgress(item.workflowStages)}
                onSkip={() => void setTracking('skipped')}
              />
            )
          ) : (
            <Select
              disabled={disabled || savingPilot}
              value={item.autoPilotUntil ?? 'off'}
              onValueChange={(value) => void setPilot(value)}
            >
              <SelectTrigger size="xs" aria-label={pilotLabel} className="ml-auto shrink-0">
                <Zap className="size-3" />
                <SelectValue>{pilotLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectItem value="off">{t('workBoard.native.crossReviewOff', 'Off')}</SelectItem>
                {stages.map((id) => (
                  <SelectItem key={id} value={id}>
                    {labels[id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
    )
  }
  const visible =
    selectedStage &&
    (stages.includes(selectedStage) ||
      (standard && !collapsed && isTrackingTrackStage(selectedStage)))
  return (
    <>
      <div
        role="group"
        aria-label={t('workBoard.stages.label', 'Workflow stages')}
        className={
          standard
            ? 'scrollbar-sleek flex min-w-0 shrink-0 flex-col gap-1 overflow-x-auto border-b px-4 py-1.5'
            : 'scrollbar-sleek flex h-10 min-w-0 shrink-0 flex-col justify-center overflow-x-auto border-b px-4'
        }
      >
        {renderTrack(stages)}
        {standard &&
          (collapsed ? (
            <div className="flex min-w-max items-center gap-2 text-2xs text-muted-foreground">
              {skipped
                ? t('workBoard.stages.trackingSkipped', 'Tracking skipped')
                : t('workBoard.stages.serverSkip', 'Tracking skipped by default for server only')}
              {skipped ? (
                !readOnly && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => void setTracking('idle')}
                  >
                    {t('workBoard.stages.restore', 'Restore')}
                  </Button>
                )
              ) : (
                <Button size="xs" variant="ghost" onClick={() => setExpanded(true)}>
                  {t('workBoard.stages.expand', 'Expand')}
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
