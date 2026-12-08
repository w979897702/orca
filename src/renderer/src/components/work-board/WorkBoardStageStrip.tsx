import { useEffect, useEffectEvent, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Check, Loader2, Play, X, Zap } from 'lucide-react'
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
import { boardRpc, type Item } from './work-board-rpc'
import { useAppStore } from '@/store'
import { requestNativeChatComposerFocus } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { loadWorkChatSender, workChatTab, workSessionKey } from './work-board-session'
import { workStageLabels, nextWorkStage } from './work-stage-labels'
import {
  workflowStageIds,
  workflowStageInstruction,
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
  const { item: current, workspace } = context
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
  const outcome = await sendMessage(
    session.sessionId,
    workflowStageInstruction(started, stage, workspace)
  )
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
  workspace,
  codexSessions,
  openDetails,
  takeFirstStageRequest,
  selectChat,
  refresh
}: StagePanelContext & {
  item: Item
  takeFirstStageRequest: () => boolean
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
  const [selectedStage, setSelectedStage] = useState<WorkflowStageId | null>(null)
  const [pending, setPending] = useState<WorkflowStageId | null>(null)
  const [savingPilot, setSavingPilot] = useState(false)
  const readOnly = !!workspace?.archivedAt || item.status === 'done' || item.status === 'canceled'
  const disabled = readOnly || !!pending
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const [dismissedSuggestion, setDismissedSuggestion] = useState<string | null>(null)
  const suggested = nextWorkStage(item)
  const suggestion =
    suggested &&
    `${suggested.previous}:${item.workflowStages[suggested.previous]?.updatedAt}:${suggested.next}`
  async function change(stage: WorkflowStageId, status?: WorkflowStageStatus) {
    if (disabled) {
      return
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
  return (
    <>
      <div
        role="group"
        aria-label={t('workBoard.stages.label', 'Workflow stages')}
        className="scrollbar-sleek flex h-10 min-w-0 shrink-0 items-center gap-1.5 overflow-x-auto border-b px-4"
      >
        {stages.map((stage, index) => {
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
                  onClick={() => setSelectedStage(selectedStage === stage ? null : stage)}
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
      </div>
      {!selectedStage &&
        item.status !== 'done' &&
        item.status !== 'canceled' &&
        suggested &&
        suggestion !== dismissedSuggestion && (
          <div className="flex h-8 min-w-0 shrink-0 items-center gap-1.5 border-b bg-muted/40 px-4 text-xs">
            <span className="min-w-0 truncate">
              {t('workBoard.cockpit.nextStage', 'Completed “{{previous}}” → Next: {{next}}', {
                previous: labels[suggested.previous],
                next: labels[suggested.next]
              })}
            </span>
            <Button size="xs" variant="ghost" onClick={() => setSelectedStage(suggested.next)}>
              {t('workBoard.cockpit.viewStage', 'View')}
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => void change(suggested.next)}
            >
              <Play />
              {t('workBoard.cockpit.runStage', 'Run')}
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              className="ml-auto"
              aria-label={t('workBoard.cockpit.hideSuggestion', 'Dismiss stage suggestion')}
              onClick={() => setDismissedSuggestion(suggestion || null)}
            >
              <X />
            </Button>
          </div>
        )}
      {selectedStage && stages.includes(selectedStage) && (
        <WorkBoardStagePanel
          item={item}
          stage={selectedStage}
          workspace={workspace}
          codexSessions={codexSessions}
          openDetails={openDetails}
          selectChat={selectChat}
          readOnly={readOnly}
          pending={!!pending}
          close={() => setSelectedStage(null)}
          change={(status) => void change(selectedStage, status)}
        />
      )}
    </>
  )
}
