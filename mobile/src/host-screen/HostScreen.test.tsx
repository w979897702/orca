import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { HostScreenProps } from './use-host-screen-controller'
import { HostScreen } from './HostScreen'
import { HostScreenHeader } from './host-screen-header'
import HostWorkBoard from './work-board/HostWorkBoard'
import { HostWorkspaceList } from './workspace-list/host-workspace-list'

const navigate = vi.hoisted(() => vi.fn())
vi.mock('./use-host-screen-controller', () => ({
  useHostScreenController: ({ hostId }: { hostId: string }) => ({
    hostId,
    actions: { navigateFromHostList: navigate },
    activeWorktreeScroll: {},
    catalog: { subscribed: true },
    hostDisplay: { title: '主机' },
    state: {},
    connState: 'connected'
  })
}))
vi.mock('react-native', () => ({ View: 'View' }))
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }))
vi.mock('../theme/themed-styles', () => ({ useThemedStyles: () => ({}) }))
vi.mock('./host-screen-styles', () => ({ hostScreenStylesSheet: {} }))
vi.mock('../components/feedback/TransientToast', () => ({ TransientToast: () => null }))
vi.mock('../bots/use-mobile-bot-group-editor', () => ({
  useMobileBotGroupEditor: () => ({ sheets: null })
}))
vi.mock('../components/feedback/MobileStateView', () => ({ MobileStateView: () => null }))
vi.mock('lucide-react-native', () => ({ CircleAlert: () => null }))
vi.mock('../i18n/use-mobile-translation', () => ({ useMobileTranslation: () => null }))
vi.mock('../components/nav-bar/PageTitle', () => ({
  PageTitle: () => null,
  useCollapsingTitle: () => ({})
}))
vi.mock('./host-screen-header', () => ({
  HostScreenHeader: () => null,
  HostConnectionStatus: () => null
}))
vi.mock('./work-board/HostWorkBoard', () => ({ default: () => null }))
vi.mock('./workspace-list/host-workspace-list', () => ({ HostWorkspaceList: () => null }))
vi.mock('./host-screen-overlays', () => ({ HostScreenOverlays: () => null }))
vi.mock('./host-bottom-bar', () => ({ HostBottomBar: () => null }))

it('主机默认展示任务中心，打开主控并返回后按主机恢复上次视图', () => {
  let view!: ReactTestRenderer
  const mount = (hostId: string) =>
    act(() => {
      view = create(createElement<HostScreenProps>(HostScreen, { hostId }))
    })
  mount('first')
  view.root.findByType(HostWorkBoard).props.onOpen('workspace', 'chat')
  expect(navigate).toHaveBeenCalledWith('/h/first/session/workspace?paneKey=chat', true)
  act(() => view.unmount())
  mount('first')
  expect(view.root.findByType(HostScreenHeader).props.homeMode).toBe('work-board')
  act(() => view.root.findByType(HostScreenHeader).props.onSelect('workspaces'))
  expect(view.root.findAllByType(HostWorkspaceList)).toHaveLength(1)
  act(() => view.unmount())
  mount('first')
  expect(view.root.findAllByType(HostWorkspaceList)).toHaveLength(1)
  act(() => view.update(createElement<HostScreenProps>(HostScreen, { hostId: 'second' })))
  expect(view.root.findAllByType(HostWorkBoard)).toHaveLength(1)
  act(() => view.unmount())
})
