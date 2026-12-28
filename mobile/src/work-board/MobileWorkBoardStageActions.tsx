import { useState } from 'react'
import { Text, View } from 'react-native'
import type { MobileWorkBoardItem } from './work-board-model'
import {
  stageRunHint,
  type WorkflowStageId,
  type WorkflowStageStatus
} from '../../../src/shared/work-items/workflow-stages'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { Button } from '../ui/components/Button'
import { AlertDialog } from '../ui/components/Dialog'
import { PullDownMenu } from '../ui/components/Menu'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'

export function MobileWorkBoardStageActions({
  item,
  stage,
  name,
  disabled,
  execute,
  setStatus
}: {
  item: MobileWorkBoardItem
  stage: WorkflowStageId
  name: string
  disabled: boolean
  execute: () => void
  setStatus: (status: WorkflowStageStatus) => void
}) {
  const [confirmation, setConfirmation] = useState<'reset' | 'rerun' | null>(null)
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const status = item.workflowStages?.[stage]?.status ?? 'idle'
  const hint = stageRunHint(item, stage, t)
  const runLabel =
    stage === 'fact_audit' && item.workflowPreset === 'standard'
      ? t('workBoard.stages.next', 'Run: {{stage}}', { stage: name })
      : t('workBoard.stages.run', 'Run this stage')
  const active = status === 'in_progress'
  const rerun = active || status === 'done'
  const reset = t('workBoard.stages.reset', 'Reset to not started')
  const again = t('workBoard.panel.rerun', 'Run again')
  const action = confirmation === 'reset' ? reset : again
  const menu = []
  if (status !== 'skipped') {
    menu.push({
      label: t('workBoard.stages.skip', 'Skip this stage'),
      onPress: () => setStatus('skipped')
    })
  }
  if (status !== 'idle') {
    menu.push({ label: reset, onPress: () => setConfirmation('reset') })
  }
  return (
    <>
      {!!hint && <Text style={styles.summaryLine}>{hint}</Text>}
      <View style={styles.formChips}>
        <Button
          size="sm"
          variant={active ? 'secondary' : 'primary'}
          disabled={disabled || !!hint}
          label={rerun ? again : runLabel}
          onPress={() => (rerun ? setConfirmation('rerun') : execute())}
        />
        {status !== 'done' && (
          <Button
            size="sm"
            variant={active ? 'primary' : 'secondary'}
            disabled={disabled}
            label={t('workBoard.stages.markDone', 'Mark as done')}
            onPress={() => setStatus('done')}
          />
        )}
        {!disabled && (
          <PullDownMenu label={t('workBoard.stages.more', 'Stage actions')} groups={[menu]} />
        )}
        <AlertDialog
          visible={!!confirmation && (confirmation !== 'rerun' || !hint)}
          title={action + ' · ' + name}
          message={
            confirmation === 'reset'
              ? t(
                  'workBoard.finish.reset',
                  'This clears the stage status. It does not undo code changes.'
                )
              : t(
                  'workBoard.finish.rerun',
                  'This resends the instruction to the coordinator and sets the stage to in progress.'
                )
          }
          cancelLabel={t('common.cancel', 'Cancel')}
          onCancel={() => setConfirmation(null)}
          action={{
            label: action,
            onPress: () => {
              setConfirmation(null)
              if (confirmation === 'reset') {
                setStatus('idle')
              } else if (confirmation === 'rerun') {
                execute()
              }
            }
          }}
        />
      </View>
    </>
  )
}
