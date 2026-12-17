import { Text, View } from 'react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { openWorkBoardLink } from './open-work-board-link'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardItem } from './work-board-model'

export function deliveryVerdicts(t: ReturnType<typeof useMobileTranslation>) {
  return {
    pending: t('workBoard.delivery.pending', 'Pending review'),
    passed: t('workBoard.delivery.passed', 'Passed'),
    changes_requested: t('workBoard.delivery.changes', 'Changes requested'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  }
}

export function DeliverySummary({
  item,
  onError
}: {
  item: MobileWorkBoardItem
  onError: (text: string) => void
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const d = item.deliverySummary
  if (!d) {
    return null
  }
  const verdict = deliveryVerdicts(t)
  const rows = [
    [
      t('workBoard.delivery.review', 'Cross-review'),
      [d.reviewStatus && verdict[d.reviewStatus], d.reviewSummary].filter(Boolean).join(' · ')
    ],
    [t('workBoard.stages.uiAcceptance', 'UI acceptance'), d.uiSummary],
    [t('workBoard.stages.trackingVerify', 'Tracking verification'), d.trackingSummary],
    [t('workBoard.delivery.risks', 'Risks'), d.risks?.join('\n')]
  ].filter(([, text]) => text?.trim())
  if (!rows.length && !d.prUrls?.length) {
    return null
  }
  return (
    <>
      <Text style={styles.deliveryLabel}>{t('workBoard.delivery.title', 'Delivery sheet')}</Text>
      <View style={styles.deliverySurface}>
        {!!d.prUrls?.length && (
          <View style={styles.deliveryRow}>
            <Text style={styles.deliveryLabel}>{t('workBoard.delivery.pr', 'Pull requests')}</Text>
            <View style={styles.deliveryRow}>
              {d.prUrls.map((url) => (
                <Text
                  key={shortLinkLabel(url)}
                  accessibilityRole="link"
                  style={styles.deliveryLink}
                  onPress={() => void openWorkBoardLink(url, t, onError)}
                >
                  {shortLinkLabel(url)}
                </Text>
              ))}
            </View>
          </View>
        )}
        {rows.map(([label, text]) => (
          <View key={label} style={styles.deliveryRow}>
            <Text style={styles.deliveryLabel}>{label}</Text>
            <Text selectable style={styles.deliveryText}>
              {text}
            </Text>
          </View>
        ))}
      </View>
    </>
  )
}

export function shortLinkLabel(url: string) {
  try {
    const { hostname, pathname } = new URL(url)
    const pr = pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/)
    return pr ? pr[2] + ' #' + pr[3] : hostname
  } catch {
    return url
  }
}
