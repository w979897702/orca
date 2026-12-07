import { useCallback, useRef, type Dispatch, type SetStateAction, type RefObject } from 'react'
import { setBoundedScopeCacheEntry } from '../../../../../../src/shared/native-chat/input/composer/native-chat-scope-cache'
import type { MobileNativeChatRowKeys } from '../projection/mobile-native-chat-row-keys'
import {
  DRAW_AHEAD_SCREENS,
  mobileNativeChatReadingDrift,
  mobileNativeChatReadingPlace,
  mobileNativeChatRowAbove,
  type MobileNativeChatReadingUnit,
  type MobileNativeChatScrollNode
} from './mobile-native-chat-reading-place'
import type { MobileNativeChatScrollMotion } from './mobile-native-chat-scroll-motion'
import type { MobileNativeChatScrollRoots } from './mobile-native-chat-scroll-roots'
import { MAX_CACHED_TRANSCRIPTS } from '../persistence/mobile-native-chat-transcript-cache'

// Anchor by key so streaming rows below cannot move the drawn range.
export type MobileNativeChatDrawn = { scope: string; firstKey: string | null; count: number }

type SavedPlace = Omit<MobileNativeChatDrawn, 'scope'> & { place: MobileNativeChatReadingUnit[] }

// One chat view serves every tab, so each chat's place lives here, for the page's lifetime.
const savedPlaces = new Map<string, SavedPlace>()

/** The rows a chat drew when the reader left it away from its tail, so its place can be put back. */
export function savedMobileNativeChatDrawn(scope: string): MobileNativeChatDrawn | null {
  const saved = savedPlaces.get(scope)
  return saved ? { scope, firstKey: saved.firstKey, count: saved.count } : null
}

/** The reader went back to the chat's tail, even while its list is not mounted to see it. */
export function forgetMobileNativeChatPlace(scope: string): void {
  savedPlaces.delete(scope)
}

type Committed = {
  first: number
  n: number
  keys: readonly string[]
  indexOf: ReadonlyMap<string, number>
  layoutKey: string
  rowKeys: Pick<MobileNativeChatRowKeys, 'scope' | 'current' | 'placement'>
}

/** Keeps the reader's place through list changes, and per chat, so returning to a chat puts it back. */
export function useMobileNativeChatPlaceKeeper<S extends MobileNativeChatScrollNode>(args: {
  setDrawn: Dispatch<SetStateAction<MobileNativeChatDrawn>>
  latest: RefObject<Committed>
  roots?: MobileNativeChatScrollRoots
  isFollowing: () => boolean
  mayCorrect: () => boolean
  write: (scroller: S, to: number) => void
  onEndDistance: (fromEnd: number, byReader: boolean, readerDelta?: number) => void
  onPlaceRestored: (scope: string, following: boolean) => void
}): {
  captureWindow: (scroller: S) => void
  notePlace: (scroller: S) => void
  keepPlace: (scroller: S, motion: MobileNativeChatScrollMotion) => void
} {
  const {
    setDrawn,
    latest,
    roots,
    isFollowing,
    mayCorrect,
    write,
    onEndDistance,
    onPlaceRestored
  } = args
  const place = useRef<MobileNativeChatReadingUnit[] | null>(null)
  // The chat whose place `place` holds; until its saved place is put back, nothing may overwrite it.
  const placedScope = useRef<string | null>(null)
  const placedLayout = useRef(latest.current.layoutKey)
  const placedFirstKey = useRef<string | undefined>(undefined)
  const readerMoved = useRef(false)

  // Keep one reading anchor so whole-pixel corrections cannot accumulate rounding drift.
  const notePlace = useCallback(
    (s: S) => {
      const { rowKeys, layoutKey, keys, indexOf, first, n } = latest.current
      if (placedScope.current !== rowKeys.scope) {
        return
      }
      place.current = isFollowing() ? null : mobileNativeChatReadingPlace(s, rowKeys)
      placedFirstKey.current = keys[first]
      placedLayout.current = layoutKey
      readerMoved.current = false
      if (place.current) {
        // A return draws from just above the place, not every row drawn while reading further up.
        const head = mobileNativeChatRowAbove(s, DRAW_AHEAD_SCREENS * s.clientHeight)
        const from = Math.max(first, indexOf.get(head ?? '') ?? first)
        const saved = { firstKey: keys[from] ?? null, count: n - from, place: place.current }
        setBoundedScopeCacheEntry(savedPlaces, rowKeys.scope, saved, MAX_CACHED_TRANSCRIPTS)
        const drawnFrom = keys[first]
        if (drawnFrom !== undefined) {
          // Anchor a sliding window to its first drawn row so arriving rows extend below a parked reader.
          setDrawn((was) => {
            const anchored =
              was.scope === rowKeys.scope &&
              was.firstKey !== null &&
              (indexOf.has(was.firstKey) || indexOf.has(rowKeys.current(was.firstKey) ?? ''))
            return anchored ? was : { scope: rowKeys.scope, firstKey: drawnFrom, count: n - first }
          })
        }
      } else {
        savedPlaces.delete(rowKeys.scope)
      }
    },
    [isFollowing, latest, setDrawn]
  )

  // With nothing saved, or its rows gone, the chat opens following.
  const restorePlace = useCallback(
    (s: S, scope: string) => {
      placedFirstKey.current = latest.current.keys[latest.current.first]
      placedScope.current = scope
      placedLayout.current = latest.current.layoutKey
      readerMoved.current = false
      const saved = savedPlaces.get(scope)
      const drift =
        saved && mobileNativeChatReadingDrift(saved.place, s, latest.current.rowKeys, roots)
      if (!saved || drift === undefined) {
        place.current = null
        savedPlaces.delete(scope)
        write(s, s.scrollHeight)
        onPlaceRestored(scope, true)
        return
      }
      place.current = saved.place
      write(s, s.scrollTop + drift)
      onPlaceRestored(scope, false)
    },
    [latest, onPlaceRestored, roots, write]
  )

  const keepPlace = useCallback(
    (s: S, motion: MobileNativeChatScrollMotion) => {
      const { rowKeys, n, layoutKey, keys, first } = latest.current
      const restoring = n === 0 || placedScope.current !== rowKeys.scope
      if (n === 0) {
        // 消息可能仍在加载，保留当前会话之前保存的位置。
        placedScope.current = null
        place.current = null
        if (isFollowing()) {
          write(s, s.scrollHeight)
        }
      } else if (restoring) {
        restorePlace(s, rowKeys.scope)
      }
      const max = Math.max(0, s.scrollHeight - s.clientHeight)
      const overscrolled = s.scrollTop < 0 || s.scrollTop > max
      // 先恢复会话再同步偏移，iOS 回弹的越界部分不算阅读位移。
      const top = Math.max(0, Math.min(s.scrollTop, max))
      const { by, moved } = motion.scrolled(top, max)
      if (restoring) {
        return
      }
      if (by === 'reader') {
        onEndDistance(max - top, true, moved)
      }
      const held = place.current
      if (isFollowing()) {
        if (held) {
          notePlace(s)
        }
        if (!overscrolled) {
          write(s, s.scrollHeight)
        }
        return
      }
      // 读者移动会改变锚点在屏幕上的目标位置；布局补偿只抵消剩余位移。
      if (held && by === 'reader') {
        readerMoved.current = true
        for (const unit of held) {
          unit.top -= moved
        }
      }
      // 行的 DOM 坐标包含弹性位移，回到边界内再测量或保存锚点。
      if (overscrolled) {
        return
      }
      if (!held) {
        notePlace(s)
        return
      }
      const drift = mobileNativeChatReadingDrift(held, s, rowKeys, roots)
      const regrouped = placedLayout.current !== layoutKey
      const windowChanged = placedFirstKey.current !== keys[first]
      if (drift === undefined || Math.abs(drift) >= 0.5) {
        if (!windowChanged && !regrouped && !mayCorrect()) {
          return
        }
        if (drift !== undefined) {
          write(s, s.scrollTop + drift)
        }
      }
      if (readerMoved.current || windowChanged || regrouped || drift === undefined) {
        notePlace(s)
      }
    },
    [isFollowing, latest, mayCorrect, notePlace, onEndDistance, restorePlace, roots, write]
  )
  // 从申请改变窗口到 React 提交之间，贴底的读者也可能已经开始上翻。
  const captureWindow = useCallback(
    (s: S) => {
      const { keys, first, rowKeys } = latest.current
      place.current = mobileNativeChatReadingPlace(s, rowKeys)
      placedFirstKey.current = keys[first]
    },
    [latest]
  )

  return { notePlace, keepPlace, captureWindow }
}
