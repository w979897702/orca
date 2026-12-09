import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { CircleAlert } from 'lucide-react-native'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SafeAreaView } from 'react-native-safe-area-context'
import { PageTitle, useCollapsingTitle } from '../components/nav-bar/PageTitle'
import { hostScreenStylesSheet as stylesSheet } from './host-screen-styles'
import { HostBottomBar } from './host-bottom-bar'
import { HostConnectionStatus, HostScreenHeader } from './host-screen-header'
import { HostScreenOverlays } from './host-screen-overlays'
import { HostWorkspaceList } from './workspace-list/host-workspace-list'
import type { HostScreenController } from './use-host-screen-controller'
import { useThemedStyles } from '../theme/themed-styles'

import HostWorkBoard from './work-board/HostWorkBoard'
import { hostSessionHref } from './workspace-actions/host-session-href'
export type HomeMode = 'work-board' | 'workspaces'
const homeModes = new Map<string, HomeMode>()
export function HostScreenView({ controller }: { controller: HostScreenController }) {
  const { hostId } = controller
  const [homeMode, setMode] = useState<HomeMode>(() => homeModes.get(hostId) ?? 'work-board')
  function selectMode(mode: HomeMode) {
    homeModes.set(hostId, mode)
    setMode(mode)
  }
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const [bottomBarHeight, setBottomBarHeight] = useState(0)
  const listRef = controller.activeWorktreeScroll.sectionListRef
  const scrollTo = useCallback(
    (offset: number) =>
      listRef.current?.getScrollResponder()?.scrollTo({ y: offset, animated: true }),
    [listRef]
  )
  const collapsingTitle = useCollapsingTitle(scrollTo)
  if (controller.state.error) {
    return (
      <View style={styles.container}>
        <MobileStateView
          icon={CircleAlert}
          title={controller.state.error}
          action={{ label: t('common.back', 'Back'), onPress: controller.actions.leaveHost }}
        />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.topChromeSafeArea} edges={['top']}>
        <HostScreenHeader
          controller={controller}
          homeMode={homeMode}
          onSelect={selectMode}
          collapsingTitle={homeMode === 'workspaces' ? collapsingTitle : undefined}
        />
      </SafeAreaView>
      {homeMode === 'work-board' ? (
        <HostWorkBoard
          hostId={hostId}
          client={controller.client}
          hostName={controller.hostDisplay.title}
          subscribed={controller.catalog.subscribed}
          connected={controller.connState === 'connected'}
          authFailed={controller.isReadOnly}
          reconnect={controller.reconnect}
          onOpen={(worktreeId, paneKey) =>
            controller.actions.navigateFromHostList(
              hostSessionHref(hostId, worktreeId, paneKey),
              true
            )
          }
        />
      ) : (
        <>
          <HostWorkspaceList
            controller={controller}
            bottomBarHeight={bottomBarHeight}
            pageTitle={{
              element: (
                <PageTitle
                  title={controller.hostDisplay.title}
                  subtitle={<HostConnectionStatus controller={controller} withReconnect />}
                  onLayout={collapsingTitle.onTitleLayout}
                />
              ),
              collapsing: collapsingTitle
            }}
          />
          <HostBottomBar controller={controller} onCoveredHeightChange={setBottomBarHeight} />
        </>
      )}
      <HostScreenOverlays controller={controller} />
    </View>
  )
}
