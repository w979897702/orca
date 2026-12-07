import type { MobileNativeChatItemJump } from './use-mobile-native-chat-item-navigation'
import { useMobileNativeChatPageItemJump } from './use-mobile-native-chat-page-item-jump'
import {
  Fragment,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type Ref
} from 'react'
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleProp,
  ViewStyle,
  ScrollViewInstance
} from 'react-native'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import type { MobileNativeChatRowKeys } from '../projection/mobile-native-chat-row-keys'
import { MobileNativeChatPageScroll } from './MobileNativeChatPageScroll'
import {
  DRAW_AHEAD_SCREENS,
  mobileNativeChatRowAbove,
  mobileNativeChatRowBoxProps,
  type MobileNativeChatScrollNode
} from './mobile-native-chat-reading-place'
import type { MobileNativeChatListHandle } from './use-mobile-native-chat-tail-follow'
import type { MobileNativeChatScrollRoots } from './mobile-native-chat-scroll-roots'
import {
  trackMobileNativeChatPageScroll,
  type MobileNativeChatScrollMotion
} from './mobile-native-chat-scroll-motion'
import {
  savedMobileNativeChatDrawn,
  useMobileNativeChatPlaceKeeper,
  type MobileNativeChatDrawn
} from './use-mobile-native-chat-place-keeper'

const FIRST_ROWS = 24
const DRAW_BATCH = 12
// While following, rows drawn past this many screens above the tail are dropped.
const TRIM_SCREENS = 6
// Fetch ahead far enough for multi-screen phone flicks.
const FETCH_AHEAD_ROWS = 40
const FETCH_REACH_SCREENS = 10
// Wait for scroll and touch rest before corrections so iOS momentum is not interrupted.
const REST_MS = 300

import {
  createMobileNativeChatGrowthHold,
  MobileNativeChatGrowthHoldContext,
  resolveMobileNativeChatHeldRows
} from './mobile-native-chat-growth-hold'
import type { MobileNativeChatScrollEventTarget } from './mobile-native-chat-scroll-gesture'

type Row = { item: NativeChatMessage; index: number }
type Scroller = MobileNativeChatScrollNode & MobileNativeChatScrollEventTarget
// RN 0.88 types these handles as native tags; on web they are the DOM nodes this list observes.
function isScroller(node: unknown): node is Scroller {
  return typeof node === 'object' && node !== null && 'addEventListener' in node
}
function domElementOf(node: unknown): Element | null {
  return typeof Element !== 'undefined' && node instanceof Element ? node : null
}
type Held = {
  rows: readonly NativeChatMessage[]
  footer: ReactElement | null
  // Freeze renderItem too: grouping/turn context changes a row even if its message is unchanged.
  renderItem: (row: Row) => ReactElement
  layoutKey: string
}

type Props = {
  itemJump?: MobileNativeChatItemJump
  roots?: MobileNativeChatScrollRoots
  ref: Ref<MobileNativeChatListHandle>
  isFollowing: () => boolean
  onEndDistance: (fromEnd: number, byReader: boolean, readerDelta?: number) => void
  onPlaceRestored: (scope: string, following: boolean) => void
  rows: readonly NativeChatMessage[]
  rowKeys: Pick<MobileNativeChatRowKeys, 'scope' | 'keyOf' | 'current' | 'placement'>
  renderItem: (row: Row) => ReactElement
  // Regrouping changes layout, so preserve the reading place through the update.
  layoutKey: string
  contentContainerStyle: StyleProp<ViewStyle>
  header: ReactElement | null
  footer: ReactElement | null
  emptyStateView: ReactElement | null
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  onNearTop?: () => void
}

export function MobileNativeChatPageList({
  ref,
  itemJump,
  roots,
  isFollowing,
  onEndDistance,
  onPlaceRestored,
  rows: liveRows,
  rowKeys,
  renderItem: liveRenderItem,
  layoutKey,
  contentContainerStyle,
  header,
  footer: liveFooter,
  emptyStateView,
  onScroll,
  onNearTop
}: Props): ReactElement {
  const scroll = useRef<ScrollViewInstance>(null)
  const scroller = useCallback((): Scroller | null => {
    const node: unknown = scroll.current?.getScrollableNode()
    return isScroller(node) ? node : null
  }, [])

  const [growth] = useState(createMobileNativeChatGrowthHold)
  const [held, setHeld] = useState<Held | null>(null)
  const live = useRef<Held>({
    rows: liveRows,
    renderItem: liveRenderItem,
    footer: liveFooter,
    layoutKey
  })
  useLayoutEffect(() => {
    live.current = { rows: liveRows, renderItem: liveRenderItem, footer: liveFooter, layoutKey }
  })
  const activeHold = held?.layoutKey === layoutKey ? held : null
  const { rows, heldAt, heldFrom } = useMemo(
    () => resolveMobileNativeChatHeldRows(activeHold?.rows, liveRows, rowKeys.keyOf),
    [activeHold, liveRows, rowKeys.keyOf]
  )
  const renderItem = (row: Row) =>
    activeHold && row.index >= heldFrom
      ? activeHold.renderItem({ item: row.item, index: row.index - heldAt })
      : liveRenderItem(row)
  const footer = activeHold ? activeHold.footer : liveFooter
  const keys = useMemo(() => rows.map(rowKeys.keyOf), [rows, rowKeys.keyOf])
  const indexOf = useMemo(() => new Map(keys.map((key, at) => [key, at])), [keys])
  const n = keys.length
  const [drawn, setDrawn] = useState<MobileNativeChatDrawn>(
    () =>
      savedMobileNativeChatDrawn(rowKeys.scope) ?? {
        scope: rowKeys.scope,
        firstKey: null,
        count: 0
      }
  )
  const kept = drawn.scope === rowKeys.scope ? drawn : savedMobileNativeChatDrawn(rowKeys.scope)
  const opening = Math.max(0, n - FIRST_ROWS)
  const firstKey = kept?.firstKey ?? null
  const normalFirst =
    firstKey === null
      ? opening
      : (indexOf.get(firstKey) ??
        indexOf.get(rowKeys.current(firstKey) ?? '') ??
        Math.max(0, n - (kept?.count ?? FIRST_ROWS)))

  const first = Math.min(normalFirst, indexOf.get(itemJump?.rowKey ?? '') ?? normalFirst)

  const latest = useRef({ first, opening, n, keys, indexOf, layoutKey, rowKeys, drawn, onNearTop })
  useLayoutEffect(() => {
    latest.current = { first, opening, n, keys, indexOf, layoutKey, rowKeys, drawn, onNearTop }
  })

  const motion = useRef<MobileNativeChatScrollMotion | null>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const retry = useRef(() => {})
  useLayoutEffect(() => {
    const s = scroller()
    if (!s) {
      return
    }
    const tracker = trackMobileNativeChatPageScroll(s, (pressed) => {
      growth.set(pressed)
      setHeld(pressed ? live.current : null)
    })
    motion.current = tracker.motion
    return () => {
      tracker.detach()
      growth.set(false)
      setHeld(null)
      motion.current = null
      clearTimeout(settleTimer.current)
      settleTimer.current = undefined
    }
  }, [rowKeys.scope, scroller, growth])

  const write = useCallback((s: MobileNativeChatScrollNode, offset: number) => {
    motion.current?.write(s, offset)
  }, [])

  const mayCorrect = useCallback(() => {
    if (!growth.held() && motion.current?.mayCorrect(REST_MS) !== false) {
      return true
    }
    // 手势结束后即使没有新消息或布局事件，也要完成延后的顶部补行或补偿。
    settleTimer.current ??= setTimeout(() => {
      settleTimer.current = undefined
      retry.current()
    }, REST_MS)
    return false
  }, [growth])

  const { notePlace, keepPlace, captureWindow } = useMobileNativeChatPlaceKeeper({
    setDrawn,
    latest,
    roots,
    isFollowing,
    mayCorrect,
    onEndDistance,
    write,
    onPlaceRestored
  })

  const keepDrawn = useCallback((at: number) => {
    const { rowKeys, keys, n, drawn } = latest.current
    const firstKey = keys[at]
    if (firstKey !== undefined && (drawn.scope !== rowKeys.scope || drawn.firstKey !== firstKey)) {
      setDrawn({ scope: rowKeys.scope, firstKey, count: n - at })
    }
  }, [])

  const drawAndFetch = useCallback(
    (s: MobileNativeChatScrollNode) => {
      const { first: at, opening, indexOf, onNearTop } = latest.current
      const screensAbove = s.scrollTop / s.clientHeight
      let next = at
      if (itemJump) {
        keepDrawn(at)
        return
      }
      if (at > 0 && screensAbove < DRAW_AHEAD_SCREENS && mayCorrect()) {
        next = Math.max(0, at - DRAW_BATCH)
      } else if (at < opening && screensAbove > TRIM_SCREENS && isFollowing()) {
        const cut = mobileNativeChatRowAbove(s, DRAW_AHEAD_SCREENS * s.clientHeight)
        next = Math.min(indexOf.get(cut ?? '') ?? at, opening)
      }
      if (next !== at && isFollowing()) {
        captureWindow(s)
      }
      // 即使窗口没有扩展也固定首行，避免连续追加消息时挤掉窗口开头。
      keepDrawn(next)
      if (at < FETCH_AHEAD_ROWS && screensAbove < FETCH_REACH_SCREENS) {
        onNearTop?.()
      }
    },
    [isFollowing, mayCorrect, keepDrawn, itemJump, captureWindow]
  )

  const scrollToOffset = useCallback(
    ({ offset }: { offset: number }) => {
      const s = scroller()
      if (s?.clientHeight) {
        write(s, offset)
        const fromEnd = Math.max(0, s.scrollHeight - s.clientHeight - s.scrollTop)
        onPlaceRestored(latest.current.rowKeys.scope, fromEnd <= 1)
        onEndDistance(fromEnd, false)
        notePlace(s)
      }
    },
    [scroller, write, onPlaceRestored, onEndDistance, notePlace]
  )

  useImperativeHandle(
    ref,
    () => ({
      scrollToEnd: () => scrollToOffset({ offset: Infinity }),
      scrollToOffset
    }),
    [scrollToOffset]
  )

  const reconcile = useCallback(() => {
    const s = scroller()
    if (!s || !s.clientHeight || !motion.current) {
      return
    }
    // 手势位移可能先于 RN Web 的节流事件到达；贴底前先读 DOM，以免撤销用户的滚动。
    keepPlace(s, motion.current)
    onEndDistance(Math.max(0, s.scrollHeight - s.clientHeight - s.scrollTop), false)
    drawAndFetch(s)
  }, [scroller, onEndDistance, keepPlace, drawAndFetch])

  useLayoutEffect(() => {
    retry.current = reconcile
    reconcile()
  })

  useMobileNativeChatPageItemJump({ itemJump, scroller, notePlace, write })

  useLayoutEffect(() => {
    const viewport = domElementOf(scroll.current?.getScrollableNode())
    const content = domElementOf(scroll.current?.getInnerViewNode())
    if (!viewport || !content || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      roots?.restoreAll()
      reconcile()
    })
    observer.observe(viewport)
    observer.observe(content)
    roots?.observeWith(observer)
    return () => {
      roots?.observeWith(null)
      observer.disconnect()
    }
  }, [scroller, roots, reconcile])

  const scrolled = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScroll(event)
      reconcile()
    },
    [onScroll, reconcile]
  )

  return (
    <MobileNativeChatGrowthHoldContext value={growth}>
      <MobileNativeChatPageScroll
        ref={scroll}
        contentContainerStyle={contentContainerStyle}
        // Let link/file taps land while the composer keyboard is up
        // instead of being swallowed by the dismiss gesture.
        keyboardShouldPersistTaps="handled"
        onScroll={scrolled}
        scrollEventThrottle={16}
      >
        {header}
        {rows.length === 0 ? (
          emptyStateView
        ) : (
          <div key={rowKeys.scope} {...mobileNativeChatRowBoxProps}>
            {rows.slice(first).map((item, at) => {
              const index = first + at
              return <Fragment key={keys[index]}>{renderItem({ item, index })}</Fragment>
            })}
          </div>
        )}
        {footer}
      </MobileNativeChatPageScroll>
    </MobileNativeChatGrowthHoldContext>
  )
}
