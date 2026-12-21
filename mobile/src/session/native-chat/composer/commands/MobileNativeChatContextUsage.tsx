import { Pressable, StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import {
  contextUsageRingReadout,
  type NativeChatContextUsageSummary
} from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import { ListGroup, ListRow } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type MobilePalette } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

const NEAR_LIMIT_PERCENTAGE = 80
const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export type MobileNativeChatContext = {
  usage: NativeChatContextUsageSummary | null
}

function contextTint(percentage: number, colors: MobilePalette): string {
  return percentage >= NEAR_LIMIT_PERCENTAGE + 10
    ? colors.statusRed
    : percentage >= NEAR_LIMIT_PERCENTAGE
      ? colors.statusAmber
      : colors.textSecondary
}

/** A ring that fills with the share of the window used. */
function ContextRing({ filled, tint }: { filled: number; tint: string }): React.JSX.Element {
  return (
    <Svg
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      style={ringStyles.ring}
      pointerEvents="none"
    >
      <Circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={tint}
        strokeWidth={RING_STROKE}
        opacity={0.25}
      />
      <Circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={tint}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={RING_CIRCUMFERENCE * (1 - filled / 100)}
      />
    </Svg>
  )
}

/** The options sheet's header button: the ring, which opens the Context page. */
export function MobileNativeChatContextRingButton({
  usage,
  onPress
}: {
  usage: NativeChatContextUsageSummary
  onPress: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { filled } = contextUsageRingReadout(usage)
  const used = t('chat.contextUsage.used', '{{percent}}% used', {
    percent: String(Math.round(filled))
  })
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('chat.contextUsage.title', 'Context')}, ${used}`}
      onPress={onPress}
      style={({ pressed }) => [styles.ringButton, pressed && pressedStyle]}
    >
      <ContextRing filled={filled} tint={contextTint(usage.percentage, colors)} />
    </Pressable>
  )
}

export function MobileNativeChatContextSection({
  usage
}: MobileNativeChatContext): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  if (!usage) {
    return null
  }
  const { filled } = contextUsageRingReadout(usage)
  return (
    <ListGroup>
      <ListRow
        title={t('chat.contextUsage.used', '{{percent}}% used', {
          percent: String(Math.round(filled))
        })}
        detail={
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: `${filled}%`, backgroundColor: contextTint(usage.percentage, colors) }
              ]}
            />
          </View>
        }
      />
    </ListGroup>
  )
}

const ringStyles = StyleSheet.create({
  ring: { transform: [{ rotate: '-90deg' }] }
})

const stylesSheet = themedStyleSheet((colors) => ({
  // A 44 pt target around the 16 pt ring.
  ringButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  track: {
    height: 4,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    overflow: 'hidden'
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill
  }
}))
