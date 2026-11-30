import { useAppStore } from '@/store'
import { useWorkCoordinatorBinding } from '@/components/tab-bar/model/use-work-coordinator-binding'
import { isCoordinatorTab } from '@/components/tab-bar/model/work-coordinator-binding'
import { terminalTabHasUnreadActivity } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import { isAgentSubjectUnread } from '@/attention/agent-attention-acknowledgement'
import { readAgentRowTurnRecords } from '@/components/dashboard/rows/dashboard-row-bucket'
import { markerTabPaneKey } from '@/store/slices/workspace-attention/workspace-marker-host'
import { markerTabAddressId } from '@/store/slices/workspace-attention/workspace-live-markers'
import { mainAgentState } from '../../../../../../shared/agent-status/lifecycle/main-agent-status'
import { composeWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'

export function useCoordinatorCardUnread(worktree: Worktree) {
  const binding = useWorkCoordinatorBinding(worktree.id)
  const tab = useAppStore(
    (s) =>
      binding && s.unifiedTabsByWorktree[worktree.id]?.find((t) => isCoordinatorTab(t, binding))
  )
  return useAppStore((s) => {
    if (!binding || (worktree.hostId && binding.host !== worktree.hostId)) {
      return null
    }
    const manual =
      !!s.workspacesMarkedUnreadByUser[
        composeWorktreeHostIdentity(worktree.hostId ?? 'local', worktree.id)
      ]
    if (manual || !tab) {
      return manual
    }

    const marker = {
      id: tab.contentType === 'terminal' ? tab.entityId : tab.id,
      sessionId: tab.contentType === 'agent-session' ? tab.entityId : null
    }
    const pane = markerTabPaneKey(s, marker)
    const entry = s.agentStatusByPaneKey.get(pane)
    const status = entry && mainAgentState(entry)
    if (status === 'working') {
      return false
    }
    return (
      terminalTabHasUnreadActivity({
        terminalTabId: marker.id,
        completionTabId: markerTabAddressId(marker),
        unreadTerminalTabs: s.unreadTerminalTabs,
        unreadAgentCompletionPanes: s.unreadAgentCompletionPanes
      }) ||
      (status === 'done' && isAgentSubjectUnread(readAgentRowTurnRecords(s), pane))
    )
  })
}
