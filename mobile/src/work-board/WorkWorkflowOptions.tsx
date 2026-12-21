import { useReleaseEnabled } from './mobile-cockpit'
import { normalizeDeliveryScope } from '../../../src/shared/work-items/delivery-scope'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets
} from '../../../src/shared/work-items/workflow-preset'

import { View } from 'react-native'
import { ChoiceRow } from './WorkBoardControls'
import {
  workScopeOptions,
  workPresetLabels,
  workReviewLabels,
  workStageLabels,
  type WorkBoardPatch
} from './work-board-workflow'
import {
  workflowStageIds,
  mainTrackStages,
  type WorkflowStageId
} from '../../../src/shared/work-items/workflow-stages'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardItem } from './work-board-model'

export function WorkWorkflowOptions({
  item,
  disabled,
  update,
  setPilot
}: {
  item: MobileWorkBoardItem
  disabled: boolean
  update: (patch: WorkBoardPatch) => void
  setPilot: (stage: WorkflowStageId | null) => void
}) {
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const preset = item.workflowPreset ?? 'standard'
  const stages = mainTrackStages(preset, item.workflowStages)
  const all: readonly WorkflowStageId[] = workflowStageIds[preset]
  const names = workStageLabels(t, preset)
  const presets = workPresetLabels(t)
  const reviews = workReviewLabels(t)
  const off = reviews.off
  const until = all.find((id) => id === item.autoPilotUntil)
  return (
    <View style={[styles.deliverySurface, styles.compactOptions]}>
      <ChoiceRow
        label={t('workBoard.native.workflowPreset', 'Workflow preset')}
        disabled={disabled}
        selected={preset}
        options={workflowPresets
          .filter((value) => releaseEnabled || value !== 'release' || preset === 'release')
          .map((value) => ({ value, label: presets[value] }))}
        onSelect={(value) => update({ workflowPreset: value })}
      />
      {preset !== 'release' && (
        <>
          <ChoiceRow
            label={t('workBoard.native.deliveryScope', 'Delivery scope')}
            options={workScopeOptions(t)}
            disabled={disabled}
            selected={normalizeDeliveryScope(item.deliveryScope)}
            onSelect={(value) => update({ deliveryScope: value })}
          />
          <ChoiceRow
            label={t('workBoard.native.crossReviewMode', 'Cross-review')}
            disabled={disabled}
            selected={item.crossReviewMode ?? defaultCrossReviewMode(preset)}
            options={crossReviewModes.map((value) => ({ value, label: reviews[value] }))}
            onSelect={(value) => update({ crossReviewMode: value })}
          />
          <ChoiceRow
            label={t('workBoard.autoPilot', 'Auto-pilot')}
            disabled={disabled}
            selected={until ?? 'off'}
            selectedLabel={
              until && !stages.includes(until)
                ? t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: names[until] })
                : undefined
            }
            options={[
              { value: 'off' as const, label: off },
              ...stages.map((value) => ({
                value,
                label: t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: names[value] })
              }))
            ]}
            onSelect={(value) => setPilot(value === 'off' ? null : value)}
          />
        </>
      )}
    </View>
  )
}
