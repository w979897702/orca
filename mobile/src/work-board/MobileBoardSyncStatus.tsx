import { View } from 'react-native'
import { Text } from '../ui/components/Text'
import { Banner } from '../ui/components/Banner'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardProps, WorkBoardErrorKind } from './work-board-model'

export function MobileBoardSyncStatus({
  syncing,
  loading,
  error,
  errorKind,
  onRefresh
}: Pick<MobileWorkBoardProps, 'syncing' | 'loading' | 'error' | 'onRefresh'> & {
  errorKind: WorkBoardErrorKind | null
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  return syncing ? (
    <View style={styles.controls}>
      <Text variant="footnote" tone="mutedForeground">
        {t('workFirst.syncing', 'Syncing…')}
      </Text>
    </View>
  ) : errorKind !== null ? (
    <View style={styles.controls} testID="work-board-status-banner">
      <Banner
        tone={errorKind === 'disconnected' ? 'warning' : 'danger'}
        title={
          errorKind === 'disconnected'
            ? t('workBoard.offlineTitle', 'Host disconnected')
            : t('workBoard.refreshFailed', 'Refresh failed')
        }
        message={error?.trim() || t('workBoard.cachedNotice', 'Showing cached data.')}
        action={
          loading
            ? undefined
            : {
                label:
                  errorKind === 'disconnected'
                    ? t('common.offline.reconnect', 'Reconnect')
                    : t('common.retry', 'Retry'),
                onPress: onRefresh
              }
        }
      />
    </View>
  ) : null
}
