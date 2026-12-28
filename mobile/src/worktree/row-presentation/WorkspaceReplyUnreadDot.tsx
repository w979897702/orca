import { useNow } from '../../hooks/use-now'
import { View } from 'react-native'
import { agentDotState } from '../agent-lineage/agent-row-display'
import { mainAgentState } from '../../../../src/shared/agent-status/lifecycle/main-agent-status'
import {
  matchesWorkCoordinator,
  coordinatorNeedsAttention
} from '../../../../src/shared/work-items/work-coordinator-key'
import { chatPaneKeySessionId } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { parsePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../theme/themed-styles'
import type { Worktree } from '../workspace-list/workspace-list-types'
import { worktreeListRowStylesSheet } from './worktree-list-row-styles'

function workspaceHasUnreadReply(
  agents: readonly RuntimeWorktreeAgentRow[],
  binding: string | null,
  now: number
) {
  return agents.some((agent) => {
    if (
      binding &&
      agent.parentPaneKey &&
      !agent.restoredUnconfirmed &&
      coordinatorNeedsAttention(
        agent.activity?.listed ? agent.activity.status : agentDotState(agent, now)
      )
    ) {
      return true
    }
    if ((binding ? mainAgentState(agent) : agent.state) === 'working' || !agent.activity?.unread) {
      return false
    }
    if (!binding) {
      return true
    }
    const chatId = chatPaneKeySessionId(agent.paneKey)
    return matchesWorkCoordinator(
      binding,
      chatId ? 'chat' : 'terminal',
      chatId ?? parsePaneKey(agent.paneKey)?.tabId,
      agent.providerSessionId
    )
  })
}

export function WorkspaceReplyUnreadDot({ item }: { item: Worktree }) {
  const now = useNow()
  const styles = useThemedStyles(worktreeListRowStylesSheet)
  const t = useMobileTranslation()
  return workspaceHasUnreadReply(item.agents ?? [], item.coordinatorKey ?? null, now) ? (
    <View
      accessible
      accessibilityLabel={t('agents.list.unread', 'Unread')}
      style={styles.unreadReplyDot}
    />
  ) : null
}
