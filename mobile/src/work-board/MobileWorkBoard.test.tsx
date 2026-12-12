import { createElement, type ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { MobileWorkBoard, type MobileWorkBoardProps } from './MobileWorkBoard'
import { IconButton } from '../ui/components/IconButton'
import { Badge } from '../ui/components/Badge'
import type { CockpitEntry } from './mobile-cockpit'
import { MobileWorkBoardAgenda } from './MobileWorkBoardAgenda'
import { MobileWorkBoardFilters } from './MobileWorkBoardFilters'
import { MobileWorkBoardList } from './MobileWorkBoardList'

vi.mock('../components/feedback/MobileStateView', () => ({}))
vi.mock('react-native', () => vi.importActual('react-native-web'))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }))
vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string) => fallback
}))
vi.mock('../ui/components/text-ancestor', () =>
  vi.importActual('../ui/components/text-ancestor.web')
)
vi.mock('../ui/components/Banner', () => ({ Banner: () => null }))
vi.mock('../ui/components/IconButton', () => ({ IconButton: () => null }))
vi.mock('./MobileWorkBoardFilters', () => ({
  MobileWorkBoardFilters: ({ tools }: { tools: ReactNode }) => tools
}))
vi.mock('./MobileWorkBoardList', () => ({ MobileWorkBoardList: () => null }))
vi.mock('./MobileWorkBoardDetailSheet', () => ({ MobileWorkBoardDetailSheet: () => null }))
vi.mock('./MobileWorkBoardCreateSheet', () => ({ MobileWorkBoardCreateSheet: () => null }))
vi.mock('./MobileWorkBoardAgenda', () => ({ MobileWorkBoardAgenda: () => null }))

const { MobileWorkBoardList: List } =
  await vi.importActual<typeof import('./MobileWorkBoardList')>('./MobileWorkBoardList')

const props: MobileWorkBoardProps = {
  items: ['固定项', '修复支付', '修复登录'].map((title, i) => ({
    title,
    id: title,
    identifier: title,
    group: i === 2 ? '2.1.6' : '2.1.7',
    status: 'in_review',
    priority: 'none',
    repos: []
  })),
  pinnedWorkIds: ['固定项'],
  hostId: 'host',
  loading: false,
  error: null,
  selectedItemId: null,
  onCreate: vi.fn(),
  onChoices: vi.fn(),
  onSetPinnedCollapsed: vi.fn(),
  onSetPins: vi.fn(),
  onSelectItem: vi.fn(),
  onRefresh: vi.fn()
}

it('待拍板筛选数包含匹配的固定项，今日焦点不受筛选影响', () => {
  let view!: ReactTestRenderer
  act(() => {
    view = create(createElement(MobileWorkBoard, props))
  })
  const filters = () => view.root.findByType(MobileWorkBoardFilters).props
  function expectCount(count: number, pinned = 1) {
    const entries: CockpitEntry[] = view.root.findByType(MobileWorkBoardList).props.entries
    const header = entries.find((e) => 'count' in e && e.group === 'in_review')
    expect(header && 'count' in header ? header.count : 0).toBe(count)
    expect(filters().count).toBe(count + pinned)
  }
  try {
    const focus = () => view.root.findByType(Badge)
    expect(focus().props.count).toBe(3)
    act(() =>
      view.root
        .findAllByType(IconButton)
        .find((button) => button.props.label === 'Today’s focus')!
        .props.onPress()
    )
    expect(view.root.findByType(MobileWorkBoardAgenda).props.brief.decisions).toHaveLength(
      props.items.length
    )
    expectCount(2)
    act(() => filters().pickVersion('217'))
    expectCount(1)
    act(() => filters().setQuery('固定项'))
    expectCount(0)
    act(() => view.update(createElement(MobileWorkBoard, { ...props, pinnedWorkIds: [] })))
    expectCount(1, 0)
    expect(focus().props.count).toBe(3)
  } finally {
    act(() => view.unmount())
  }
})

it('折叠立即生效，较早的快照不能撤销手机的操作', async () => {
  let confirm!: () => void
  const save = () =>
    new Promise<void>((resolve) => {
      confirm = resolve
    })
  const board = (collapsed: boolean) =>
    createElement(MobileWorkBoard, {
      ...props,
      mobilePinnedCollapsed: collapsed,
      onSetPinnedCollapsed: save
    })
  let view!: ReactTestRenderer
  act(() => {
    view = create(board(false))
  })
  const list = () => view.root.findByType(MobileWorkBoardList).props
  try {
    act(() => {
      void list().togglePinned()
    })
    expect(list().pinnedCollapsed).toBe(true)
    await act(async () => {
      confirm()
    })
    expect(list().pinnedCollapsed).toBe(true)
    act(() => view.update(board(true)))
    act(() => view.update(board(false)))
    expect(list().pinnedCollapsed).toBe(false)
  } finally {
    act(() => view.unmount())
  }
})

it('卡片随主机未读标记亮点和消点，运行中仍显示转圈', async () => {
  const { ActivityIndicator, View } = await import('react-native')
  const { workBoardStylesSheet } = await import('./work-board-styles')
  const { getMobileColorScheme } = await import('../theme/mobile-theme')
  const dot = workBoardStylesSheet.resolve(getMobileColorScheme()).dot
  const item = { ...props.items[0]!, liveSummary: '交付结果' }
  const list = (unread: boolean, working = false) =>
    createElement(List, {
      entries: [{ ...item, running: working, status: working ? 'in_progress' : 'in_review' }],
      unreadIds: new Set(unread ? [item.id] : []),
      pinnedCollapsed: false,
      prs: {},
      loading: false,
      disabled: false,
      bottomInset: 0,
      open: vi.fn(),
      details: vi.fn(),
      onRefresh: vi.fn()
    })
  let view!: ReactTestRenderer
  act(() => {
    view = create(list(true))
  })
  const dots = () =>
    view.root.findAll(
      (node) =>
        node.type === View && Array.isArray(node.props.style) && node.props.style.includes(dot)
    )
  try {
    expect(dots()).toHaveLength(1)
    act(() => view.update(list(false)))
    expect(dots()).toHaveLength(0)
    act(() => view.update(list(true, true)))
    expect(dots()).toHaveLength(0)
    expect(view.root.findAllByType(ActivityIndicator)).toHaveLength(1)
  } finally {
    act(() => view.unmount())
  }
})
