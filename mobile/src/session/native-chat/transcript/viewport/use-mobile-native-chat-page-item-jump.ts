import { useLayoutEffect } from 'react'
import { spacing } from '../../../../theme/mobile-theme'
import {
  mobileNativeChatRowId,
  type MobileNativeChatScrollNode
} from './mobile-native-chat-reading-place'
import type { MobileNativeChatItemJump } from './use-mobile-native-chat-item-navigation'

export function useMobileNativeChatPageItemJump({
  itemJump,
  scroller,
  notePlace,
  write
}: {
  itemJump?: MobileNativeChatItemJump
  scroller: () => MobileNativeChatScrollNode | null
  notePlace: (scroller: MobileNativeChatScrollNode) => void
  write: (node: MobileNativeChatScrollNode, offset: number) => void
}) {
  useLayoutEffect(() => {
    const s = scroller()
    if (!s?.clientHeight || !itemJump) {
      return
    }
    const node = Array.from(s.querySelectorAll('[data-testid^="chat-row:"]')).find(
      (node) => node.getAttribute('data-testid') === mobileNativeChatRowId(itemJump.rowKey)
    )
    if (!node) {
      return
    }
    const box = node.getBoundingClientRect()
    const view = s.getBoundingClientRect()
    if (box.bottom <= box.top) {
      return
    }
    if (box.top < view.top + spacing.lg || box.bottom > view.bottom) {
      itemJump.beforeScroll()
      write(s, s.scrollTop + box.top - view.top - spacing.lg)
    }
    notePlace(s)
    itemJump.complete()
  }, [itemJump, notePlace, scroller, write])
}
