import { Pressable, ScrollView, Text, View } from 'react-native'
import { Check, Circle, CircleDot, CircleMinus } from 'lucide-react-native'
import type { WorkflowStageId } from '../../../src/shared/work-items/workflow-stages'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardItem } from './work-board-model'
import { useMobileBoardUsage } from './feature-usage'
import { workStageLabels } from './work-board-workflow'
export function MobileWorkBoardStageStrip({
  item,
  ids,
  busy,
  selectedStage,
  toggle
}: {
  item: MobileWorkBoardItem
  ids: readonly WorkflowStageId[]
  busy: boolean
  selectedStage: WorkflowStageId | null
  toggle: (id: WorkflowStageId) => void
}) {
  const usage = useMobileBoardUsage()
  const t = useMobileTranslation()
  const names = workStageLabels(t, item.workflowPreset ?? 'standard')
  const colors = useUiColors()
  const styles = useUiStyles(workBoardStylesSheet)
  const states = {
    idle: [Circle, colors.mutedForeground, t('workBoard.stages.idle', 'Not started')],
    in_progress: [CircleDot, colors.brandText, t('workBoard.status.in_progress', 'In progress')],
    done: [Check, colors.successText, t('workBoard.status.done', 'Done')],
    skipped: [CircleMinus, colors.mutedForeground, t('workBoard.stages.skipped', 'Skipped')]
  } as const
  const release = item.workflowPreset === 'release'
  const chips = ids.map((id, index) => {
    const status = item.workflowStages?.[id]?.status ?? 'idle'
    const [Icon, stateColor, statusName] = states[status]
    const selected = selectedStage === id
    const color = selected
      ? colors.brandForeground
      : status === 'idle'
        ? colors.foreground
        : stateColor
    return (
      <Pressable
        key={id}
        accessibilityRole="button"
        disabled={busy}
        accessibilityState={{ disabled: busy, expanded: selectedStage === id }}
        accessibilityLabel={`${index + 1}. ${names[id]} · ${statusName}`}
        style={styles.stageTouch}
        onPress={() => {
          if (selectedStage !== id) {
            usage('panel')
          }
          toggle(id)
        }}
      >
        <View
          style={[
            styles.stageChip,
            status === 'done' && styles.doneStage,
            status === 'in_progress' && styles.currentStage,
            selected && styles.selectedStage
          ]}
        >
          {status === 'idle' || (release && status !== 'done') ? (
            <Text style={[styles.summaryLine, { color }]}>{index + 1}</Text>
          ) : (
            <Icon size={13} color={color} />
          )}
          <Text
            style={[styles.summaryLine, { color }, status === 'skipped' && styles.skippedStage]}
          >
            {names[id]}
          </Text>
          {release && status === 'in_progress' && (
            <Text style={[styles.summaryLine, { color }]}>{statusName}</Text>
          )}
        </View>
      </Pressable>
    )
  })
  return release ? (
    <View style={styles.formChips}>{chips}</View>
  ) : (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.stageStrip}
    >
      {chips}
    </ScrollView>
  )
}
