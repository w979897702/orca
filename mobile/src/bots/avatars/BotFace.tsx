import type { ReactNode } from 'react'
import { View } from 'react-native'
import { WorkingRing } from '../../agents/presentation/AgentStateDot'
import { radii } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

export type BotFaceState = 'ask' | 'work' | 'new' | 'asleep' | 'idle'

/** A row's face lane: the ring around a bot's picture. What nests under a bot lines up with it. */
export const BOT_LANE = 40

// The Feed strip's large faces and the Bots list's row faces: one look, two sizes.
const SIZES = {
  strip: { ring: 64, avatar: 54, stroke: 2.5, badge: 20, dot: 16, border: 2.5, inset: 2, mark: 11 },
  row: { ring: BOT_LANE, avatar: 32, stroke: 2, badge: 15, dot: 11, border: 2, inset: -1, mark: 9 }
} as const

export function BotFace(props: {
  state: BotFaceState
  size: keyof typeof SIZES
  stopped?: boolean
  /** What it sits on, when not the grouped page: the badge is cut out of it. */
  surface?: string
  /** Matches an enclosing FlatList keyExtractor so off-screen working rings pause. */
  visibilityKey?: string
  /** Draws the picture at the size this face gives it. */
  children: (avatarSize: number) => ReactNode
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const { state } = props
  const surface = props.surface ?? colors.groupedPage
  const size = SIZES[props.size]
  const badge = (fill: string, side: number = size.badge) => ({
    width: side,
    height: side,
    right: size.inset + (size.badge - side) / 2,
    bottom: size.inset + (size.badge - side) / 2,
    borderWidth: size.border,
    borderColor: surface,
    backgroundColor: fill
  })
  return (
    <View
      style={{
        width: size.ring,
        height: size.ring,
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      {state === 'work' ? (
        <WorkingRing
          size={size.ring}
          strokeWidth={size.stroke}
          style={styles.ringAt}
          visibilityKey={props.visibilityKey}
        />
      ) : null}
      <View style={state === 'asleep' ? styles.asleep : undefined}>
        {props.children(size.avatar)}
      </View>
      {state === 'new' ? <View style={[styles.badge, badge(colors.accentBlue, size.dot)]} /> : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: radii.pill,
    borderColor: colors.agentQuestion
  },
  ringAt: { position: 'absolute', top: 0, left: 0 },
  asleep: { opacity: 0.45 },
  // Bottom right, ringed in the page so it reads as cut out of the avatar.
  badge: {
    position: 'absolute',
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mark: { color: colors.onAccent, fontWeight: '800' }
}))
