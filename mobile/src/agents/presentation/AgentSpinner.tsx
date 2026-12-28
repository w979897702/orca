import { useState } from 'react'
import { View } from 'react-native'
import type { AgentWorkingMode } from '../../../../src/shared/agent-status/contracts/agent-status-types'
import type { WorktreeStatus } from '../../../../src/shared/worktree/row-display/worktree-status-rollup'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { radii } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useReduceMotion } from '../../platform/accessibility/use-reduced-motion'
import { ArrivalFade } from '../../components/motion/ArrivalFade'
import { WorkingRing } from './AgentStateDot'

const STATUS_SLOT_SIZE = 12

export type AgentSpinnerStatus = WorktreeStatus | 'blocked' | 'waiting'

type AgentSpinnerProps = {
  unread?: boolean
  status: AgentSpinnerStatus | null
  workingMode?: AgentWorkingMode
  paused?: boolean
  visibilityKey?: string
  /** Turns the working ring with every other `inStep` ring. */
  inStep?: boolean
}

/** `status` null is a state not known yet (rows from the phone's store): the slot keeps its width, empty. */
export function AgentSpinner(props: AgentSpinnerProps) {
  const styles = useThemedStyles(stylesSheet)
  const [startedEmpty] = useState(props.status === null)
  if (startedEmpty) {
    return <ArrivingAgentStatus {...props} />
  }
  return props.status === null ? (
    <View style={styles.wrapper} />
  ) : (
    <AgentStatusGlyph {...props} status={props.status} />
  )
}

// Mounted with the empty slot, so the motion preference is read before the dot arrives and fades in.
function ArrivingAgentStatus(props: AgentSpinnerProps) {
  const styles = useThemedStyles(stylesSheet)
  const reducedMotion = useReduceMotion()
  if (props.status === null) {
    return <View style={styles.wrapper} />
  }
  return (
    <ArrivalFade animate={reducedMotion === false}>
      <AgentStatusGlyph {...props} status={props.status} />
    </ArrivalFade>
  )
}

function AgentStatusGlyph({
  status,
  workingMode,
  unread,
  paused,
  visibilityKey,
  inStep
}: AgentSpinnerProps) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const running = status === 'working' && workingMode !== 'monitoring'
  return (
    <View style={styles.wrapper}>
      {running ? (
        <WorkingRing
          size={STATUS_SLOT_SIZE}
          paused={paused}
          visibilityKey={visibilityKey}
          inStep={inStep}
        />
      ) : unread ? (
        <View
          accessible
          accessibilityLabel={t('agents.list.unread', 'Unread')}
          style={styles.dot}
        />
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  wrapper: {
    width: STATUS_SLOT_SIZE,
    height: STATUS_SLOT_SIZE,
    alignItems: 'center',
    justifyContent: 'center'
  },
  dot: { width: 8, height: 8, borderRadius: radii.pill, backgroundColor: colors.accentBlue }
}))
