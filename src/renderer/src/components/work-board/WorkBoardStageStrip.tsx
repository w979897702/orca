import { useEffect, useEffectEvent, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Check, Loader2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { boardRpc, type Item } from './work-board-rpc'
import { localChatTarget, workSessionKey } from './work-board-session'
import { workStageLabels } from './work-stage-labels'
import {
  workflowStageIds,
  workflowStageInstruction,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'

export function WorkBoardStageStrip({
  item,
  archived,
  takeFirstStageRequest,
  selectCoordinator,
  refresh
}: {
  item: Item
  archived: boolean
  takeFirstStageRequest: () => boolean
  selectCoordinator: (key: string) => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const labels = workStageLabels(t, item.workflowPreset)
  const statuses = {
    idle: t('workBoard.stages.idle', 'Not started'),
    in_progress: t('workBoard.native.inProgress', 'In progress'),
    done: t('workBoard.native.done', 'Done'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  }
  const [pending, setPending] = useState<WorkflowStageId | null>(null)
  const [savingPilot, setSavingPilot] = useState(false)
  const disabled = archived || item.status === 'done' || item.status === 'canceled' || !!pending
  async function run(stage: WorkflowStageId) {
    let context = await boardRpc('get', { id: item.id })
    const bound = context.item.orcaSessions?.find(
      (s) => workSessionKey(s) === context.item.orcaCoordinator
    )
    const { key, session } = bound
      ? { key: workSessionKey(bound), session: bound }
      : await boardRpc('openCoordinator', { id: item.id, presentation: 'background' })
    if (session?.kind !== 'chat') {
      throw new Error(
        t(
          'workBoard.stages.chatRequired',
          'Choose a native chat as the coordinator to run a stage.'
        )
      )
    }
    selectCoordinator(key)
    if (!item.orcaSessions?.some((s) => workSessionKey(s) === key)) {
      await refresh()
    }
    if (!bound) {
      context = await boardRpc('get', { id: item.id })
    }
    const { item: current, workspace } = context
    if (current.orcaCoordinator !== key) {
      throw new Error(
        t('workBoard.stages.coordinatorChanged', 'The coordinator changed. Run the stage again.')
      )
    }
    const { sendStructuredAgentSessionMessage } =
      await import('@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender')
    const previous = current.workflowStages[stage]
    const started = await boardRpc('stage.set', {
      id: item.id,
      stage,
      status: 'in_progress',
      incrementRunCount: true,
      ifStageUpdatedAt: previous?.updatedAt ?? null
    })
    const sent = sendStructuredAgentSessionMessage({
      sessionId: session.sessionId,
      target: localChatTarget,
      text: workflowStageInstruction(started, stage, workspace),
      delivery: 'queue-if-active',
      callerKeepsText: true
    })
    const outcome = await sent?.outcome
    if (outcome === 'recorded') {
      return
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
  async function change(stage: WorkflowStageId, status?: WorkflowStageStatus) {
    if (disabled) {
      return
    }
    setPending(stage)
    try {
      await (status ? boardRpc('stage.set', { id: item.id, stage, status }) : run(stage))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      await refresh()
      setPending(null)
    }
  }
  const start = useEffectEvent(() => {
    if (takeFirstStageRequest()) {
      void change(workflowStageIds[item.workflowPreset][0])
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
    try {
      const result = await boardRpc('autoPilot.set', {
        id: item.id,
        untilStage: value === 'off' ? null : value
      })
      if (result.contextSyncWarning) {
        toast.warning(result.contextSyncWarning)
      }
      await refresh()
    } catch (error) {
      toast.error(String(error))
    } finally {
      setSavingPilot(false)
    }
  }
  return (
    <div
      role="group"
      aria-label={t('workBoard.stages.label', 'Workflow stages')}
      className="scrollbar-sleek flex h-10 min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto border-b px-4"
    >
      {workflowStageIds[item.workflowPreset].map((stage, index) => {
        const status = item.workflowStages[stage]?.status ?? 'idle'
        return (
          <ContextMenu key={stage}>
            <ContextMenuTrigger asChild disabled={disabled}>
              <Button
                size="pill"
                variant={status === 'in_progress' ? 'theme-accent' : 'secondary'}
                disabled={disabled}
                data-stage={stage}
                data-status={status}
                aria-label={`${index + 1}. ${labels[stage]} · ${statuses[status]}`}
                onClick={() => void change(stage)}
              >
                {pending === stage ? (
                  <Loader2 aria-hidden className="size-3 motion-safe:animate-spin" />
                ) : status === 'done' ? (
                  <Check aria-hidden className="size-3 text-status-success" />
                ) : status === 'in_progress' ? (
                  <span
                    aria-hidden
                    className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
                  />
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
                <ContextMenuItem onSelect={() => void change(stage)}>
                  {t('workBoard.stages.run', 'Run this stage')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void change(stage, 'done')}>
                  {t('workBoard.stages.markDone', 'Mark as done')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void change(stage, 'skipped')}>
                  {t('workBoard.stages.skip', 'Skip this stage')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void change(stage, 'idle')}>
                  {t('workBoard.stages.reset', 'Reset to not started')}
                </ContextMenuItem>
              </ContextMenuContent>
            )}
          </ContextMenu>
        )
      })}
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
          {workflowStageIds[item.workflowPreset].map((id) => (
            <SelectItem key={id} value={id}>
              {labels[id]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
