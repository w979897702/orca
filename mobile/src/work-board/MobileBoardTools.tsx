import { useReleaseEnabled } from './mobile-cockpit'
import { Badge } from '../ui/components/Badge'
import { IconButton } from '../ui/components/IconButton'
import {
  Add01Icon,
  GitPullRequestIcon,
  Refresh01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon
} from '../ui/icons/icon-set'
import { View } from 'react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { useMobileBoardUsage, mobileUsageAction } from './feature-usage'
export function MobileBoardTools({
  loading,
  disconnected,
  onRefresh,
  setAgenda,
  create,
  prCount,
  focusCount
}: {
  loading: boolean
  disconnected?: boolean
  onRefresh: () => void
  setAgenda: (view: 'prs' | 'brief' | 'calendar') => void
  create: () => void
  prCount: number
  focusCount: number
}) {
  const styles = useUiStyles(workBoardStylesSheet)
  const usage = useMobileBoardUsage()
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  return (
    <View style={styles.statusRow}>
      <View>
        <IconButton
          variant="plain"
          icon={GitPullRequestIcon}
          label={t('workBoard.myPrs.nav', 'My PRs')}
          onPress={() => setAgenda('prs')}
        />
        {!!prCount && (
          <View pointerEvents="none" style={styles.badgeAnchor}>
            <Badge count={prCount} onIcon />
          </View>
        )}
      </View>
      <View>
        <IconButton
          variant="plain"
          icon={CheckmarkCircle02Icon}
          label={t('workBoard.brief.title', 'Today’s focus')}
          onPress={mobileUsageAction(usage, 'brief', () => setAgenda('brief'))}
        />
        <View pointerEvents="none" style={styles.badgeAnchor}>
          <Badge count={focusCount} onIcon />
        </View>
      </View>
      {releaseEnabled && (
        <IconButton
          variant="plain"
          icon={Calendar03Icon}
          label={t('workBoard.calendar.title', 'Release calendar')}
          onPress={mobileUsageAction(usage, 'releases', () => setAgenda('calendar'))}
        />
      )}
      <IconButton
        variant="filled"
        inset
        icon={Add01Icon}
        label={t('workBoard.create', 'New Work')}
        disabled={disconnected}
        onPress={create}
      />
      <IconButton
        variant="plain"
        icon={Refresh01Icon}
        label={t('common.refresh', 'Refresh')}
        onPress={onRefresh}
        disabled={loading}
      />
    </View>
  )
}
