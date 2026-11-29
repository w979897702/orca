import { View } from 'react-native'
import {
  contextUsageRingReadout,
  type NativeChatContextUsageSummary
} from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import { ListGroup, ListRow, SectionHeader } from '../../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { radii, spacing, type MobilePalette } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

const NEAR_LIMIT_PERCENTAGE = 80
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
    <>
      <SectionHeader title={t('chat.contextUsage.title', 'Context')} />
      <ListGroup>
        <ListRow
          key="usage"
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
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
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
