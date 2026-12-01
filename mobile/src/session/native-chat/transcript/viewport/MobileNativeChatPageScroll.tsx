import type { Ref } from 'react'
import {
  ScrollView,
  View,
  type ScrollViewProps,
  type ViewStyle,
  type ScrollViewInstance
} from 'react-native'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
export function MobileNativeChatPageScroll({
  ref,
  children,
  contentContainerStyle,
  ...props
}: ScrollViewProps & { ref?: Ref<ScrollViewInstance> }) {
  const pageScroll = useThemedStyles(pageScrollSheet)
  return (
    <ScrollView
      ref={ref}
      {...props}
      style={pageScroll.viewport}
      contentContainerStyle={pageScroll.content}
    >
      <View style={contentContainerStyle}>{children}</View>
    </ScrollView>
  )
}

const pageScrollSheet = themedStyleSheet((colors) => {
  // 由列表补偿顶部插行，避免浏览器重复调整同一个锚点。
  const viewport: ViewStyle & { overflowAnchor: 'none' } = {
    flexDirection: 'column',
    overflowAnchor: 'none',
    // Opaque scroller layer: some Android GPUs draw its transparent pixels black during selection (#36553).
    backgroundColor: colors.chatCanvas
  }
  return {
    viewport,
    // A short chat still fills the screen from the top.
    content: { flexGrow: 1, flexShrink: 0 }
  }
})
