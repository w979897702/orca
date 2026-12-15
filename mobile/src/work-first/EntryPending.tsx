import { SafeAreaView } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileStateView } from '../components/feedback/MobileStateView'
import type { MobileHomeData } from '../home/use-mobile-home-data'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
export function EntryPending({ data }: { data: MobileHomeData }) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const failed = data.hostCatalogLoaded && !data.hostCatalogAuthoritative
  return (
    <SafeAreaView style={styles.container}>
      <MobileStateView
        loading={!failed}
        title={
          failed
            ? t('home.screen.pairingCheckFailed', 'Could not check pairing')
            : t('workBoard.title', 'Task Center')
        }
        action={
          failed
            ? {
                label: t('home.screen.tryAgain', 'Please try again.'),
                onPress: data.retryCatalog
              }
            : null
        }
      />
    </SafeAreaView>
  )
}
const stylesSheet = themedStyleSheet((colors) => ({
  container: { flex: 1, backgroundColor: colors.groupedPage }
}))
