import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { runWorkStage } from './run-work-stage'
import { useAppStore } from '@/store'
import { requestNativeChatComposerFocus } from '@/lib/text-input/focus/native-chat-composer-focus-intent'
import { workChatTab } from './work-board-session'
import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { workStageLabels, stageConfirmation } from './work-stage-labels'
import { trackBoardUsage, boardRpc, type Item } from './work-board-rpc'
import type {
  WorkflowStageId,
  WorkflowStageStatus
} from '../../../../shared/work-items/workflow-stages'

export function useWorkStageActions(
  item: Item,
  readOnly: boolean,
  refresh: () => Promise<void>,
  selectChat: (key: string) => void
) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const labels = workStageLabels(t, item.workflowPreset)
  const [pending, setPending] = useState<WorkflowStageId | null>(null)
  const [savingPilot, setSavingPilot] = useState(false)
  const disabled = readOnly || !!pending || savingPilot
  async function change(stage: WorkflowStageId, status?: WorkflowStageStatus, onRun?: () => void) {
    if (disabled) {
      return
    }
    const previous = item.workflowStages[stage]?.status
    const reset = status === 'idle'
    const needsConfirmation =
      reset || (!status && (previous === 'done' || previous === 'in_progress'))
    if (needsConfirmation && !(await confirm(stageConfirmation(t, labels[stage], reset)))) {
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
          onRun?.()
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
        await refresh().catch((error) => toast.error(String(error)))
        setPending(null)
      })
  }
  const pilotLabel = item.autoPilotUntil
    ? t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: labels[item.autoPilotUntil] })
    : t('workBoard.pilot.off', 'Auto-pilot · Off')
  async function setPilot(value: string) {
    if (disabled) {
      return
    }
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
  return { pending, setPending, disabled, change, pilotLabel, setPilot, readOnly }
}
export type WorkStageActions = ReturnType<typeof useWorkStageActions>
