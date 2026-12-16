import { Pressable, View } from 'react-native'
import { Text } from '../ui/components/Text'
import { PopUpMenu, type PopUpMenuProps } from '../ui/components/Menu'
import { useWorkListStyles } from './work-board-styles'
export function ChoiceRow<T extends string>(props: PopUpMenuProps<T> & { disabled?: boolean }) {
  const s = useWorkListStyles()
  return (
    <View style={s.choiceRow}>
      <Text variant="subhead" style={s.flex}>
        {props.label}
      </Text>
      <View style={s.choiceValue}>
        {props.disabled ? (
          <Text variant="subhead" tone="mutedForeground">
            {props.options.find((o) => o.value === props.selected)?.label ?? props.selectedLabel}
          </Text>
        ) : (
          <PopUpMenu {...props} />
        )}
      </View>
    </View>
  )
}

export function BoardPill({
  label,
  selected,
  onPress,
  compact,
  onCard,
  disabled
}: {
  label: string
  selected: boolean
  compact?: boolean
  onCard?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const s = useWorkListStyles()
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={compact ? s.filterTouch : s.stageTouch}
    >
      {({ pressed }) => (
        <View
          style={[
            s.stageChip,
            compact && s.filterChip,
            onCard && s.cardPill,
            selected && (compact ? s.selectedFilter : s.selectedStage),
            pressed && !selected && s.rowPressed
          ]}
        >
          <Text
            variant={compact ? 'caption' : 'footnote'}
            weight={compact && !selected ? 'medium' : 'semibold'}
            tone={selected ? (compact ? 'brandText' : 'brandForeground') : 'foreground'}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  )
}
