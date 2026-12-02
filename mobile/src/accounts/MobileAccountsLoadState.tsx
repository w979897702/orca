import {
  HostOfflineBanner,
  type useHostOfflineBanner
} from '../components/host-connection/HostOfflineBanner'
import { ActivityIndicator, Text } from 'react-native'
import { formatOfflineAsOfTime } from '../components/host-connection/offline-as-of-time'
import { stylesSheet } from './mobile-accounts-screen-styles'
import { useThemedStyles } from '../theme/themed-styles'
import { CircleAlert } from 'lucide-react-native'
import {
  MobileLoadErrorState,
  MobileOfflineState,
  MobileStateView
} from '../components/feedback/MobileStateView'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import type { ConnectionState } from '../transport/connection/connection-state'

/** Accounts before its first snapshot: connecting, offline, re-pair, failed load or loading. */
export function MobileAccountsLoadState({
  connState,
  hostName,
  error,
  onRetry,
  onReconnect,
  onRepair
}: {
  connState: ConnectionState
  hostName: string
  error: string | null
  onRetry: () => void
  onReconnect: (() => void) | null
  onRepair: () => void
}) {
  const t = useMobileTranslation()
  // A missing host never connects, so its error must not wait behind the connecting spinner.
  if (error && (connState === 'connected' || !hostName)) {
    return (
      <MobileLoadErrorState error={error} onRetry={connState === 'connected' ? onRetry : null} />
    )
  }
  if (connState === 'auth-failed') {
    return (
      <MobileStateView
        icon={CircleAlert}
        title={t('components.hostCard.pairingInvalid', 'Pairing invalid')}
        message={t(
          'accounts.screen.pairingInvalidMessage',
          'Re-pair this phone with your desktop to see its accounts.'
        )}
        action={{
          label: t('components.authFailedBannerActions.repair', 'Re-pair'),
          onPress: onRepair
        }}
      />
    )
  }
  if (connState === 'disconnected' || connState === 'reconnecting') {
    return <MobileOfflineState hostName={hostName} onReconnect={onReconnect} />
  }
  if (connState !== 'connected') {
    return (
      <MobileStateView
        loading
        title={
          hostName
            ? t('accounts.screen.connectingTo', 'Connecting to {{name}}…', { name: hostName })
            : t('accounts.screen.connecting', 'Connecting to host…')
        }
      />
    )
  }
  return (
    <MobileStateView loading title={t('accounts.screen.loadingAccounts', 'Loading accounts…')} />
  )
}

function AccountSnapshotTime({ readAt }: { readAt: number }) {
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  const styles = useThemedStyles(stylesSheet)
  return (
    <Text style={styles.groupNote}>
      {t('components.hostOfflineBanner.asOf', 'As of {{time}}', {
        time: formatOfflineAsOfTime(readAt, t, locale)
      })}
    </Text>
  )
}

export function RefreshingIcon({ color }: { color?: string }) {
  return <ActivityIndicator size="small" color={color} />
}

export function AccountSnapshotStatus({
  hostName,
  banner,
  readAt
}: {
  hostName: string
  banner: ReturnType<typeof useHostOfflineBanner>
  readAt: number | null
}) {
  if (banner) {
    return (
      <HostOfflineBanner
        hostName={hostName}
        offline={banner.offline}
        asOf={banner.asOf}
        onRetry={banner.retry}
      />
    )
  }
  return readAt === null ? null : <AccountSnapshotTime readAt={readAt} />
}
