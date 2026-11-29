import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useWorkCoordinatorBinding } from '@/components/tab-bar/model/use-work-coordinator-binding'
import { isCoordinatorTab } from '@/components/tab-bar/model/work-coordinator-binding'
import { terminalTabHasUnreadActivity } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import { isAgentSubjectUnread } from '@/attention/agent-attention-acknowledgement'
import { readAgentRowTurnRecords } from '@/components/dashboard/rows/dashboard-row-bucket'
import { markerTabPaneKey } from '@/store/slices/workspace-attention/workspace-marker-host'
import { markerTabAddressId } from '@/store/slices/workspace-attention/workspace-live-markers'
import {
  isAgentStatusFresh,
  AGENT_STATUS_STALE_AFTER_MS
} from '../../../../../../shared/agent-status/contracts/agent-status-freshness'
import { mainAgentState } from '../../../../../../shared/agent-status/lifecycle/main-agent-status'
import {
  applyAgentPaneActivityFlags,
  createAgentPaneActivityFlags,
  rankWorktreeStatus
} from '../../../../../../shared/worktree/row-display/worktree-status-rollup'
import { composeWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'

export function useCoordinatorCardStatus(worktree: Worktree) {
  const binding = useWorkCoordinatorBinding(worktree.id)
  const tab = useAppStore(
    (s) =>
      binding && s.unifiedTabsByWorktree[worktree.id]?.find((t) => isCoordinatorTab(t, binding))
  )
  return useAppStore(
    useShallow((s) => {
      if (!binding || (worktree.hostId && binding.host !== worktree.hostId)) {
        return null
      }
      const manual =
        !!s.workspacesMarkedUnreadByUser[
          composeWorktreeHostIdentity(worktree.hostId ?? 'local', worktree.id)
        ]
      const flags = createAgentPaneActivityFlags()
      let unread = manual
      if (tab) {
        const marker = {
          id: tab.contentType === 'terminal' ? tab.entityId : tab.id,
          sessionId: tab.contentType === 'agent-session' ? tab.entityId : null
        }
        const pane = markerTabPaneKey(s, marker)
        const entry = s.agentStatusByPaneKey.get(pane)
        if (
          entry &&
          !entry.restoredUnconfirmed &&
          isAgentStatusFresh(entry, Date.now(), AGENT_STATUS_STALE_AFTER_MS)
        ) {
          applyAgentPaneActivityFlags(flags, { ...entry, state: mainAgentState(entry) })
        }
        unread ||=
          terminalTabHasUnreadActivity({
            terminalTabId: marker.id,
            completionTabId: markerTabAddressId(marker),
            unreadTerminalTabs: s.unreadTerminalTabs,
            unreadAgentCompletionPanes: s.unreadAgentCompletionPanes
          }) ||
          (entry !== undefined &&
            mainAgentState(entry) === 'done' &&
            isAgentSubjectUnread(readAgentRowTurnRecords(s), pane))
      }
      return { status: rankWorktreeStatus('active', flags), unread }
    })
  )
}
