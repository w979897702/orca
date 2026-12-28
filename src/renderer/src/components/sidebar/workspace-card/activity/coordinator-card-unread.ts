import { agentRowFields } from './worktree-agent-host-ownership'
import { coordinatorNeedsAttention } from '../../../../../../shared/work-items/work-coordinator-key'
import { getSharedWorktreeAgentRowsSelector } from './worktree-agent-rows-projection'
import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { AppState } from '@/store/types'
import {
  getWorkCoordinatorBinding,
  selectCoordinatorTab
} from '@/components/tab-bar/model/work-coordinator-binding'
import { terminalTabHasUnreadActivity } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import { isAgentSubjectUnread } from '@/attention/agent-attention-acknowledgement'
import { readAgentRowTurnRecords } from '@/store/slices/agent-status/projection/dashboard-row-bucket'
import { markerTabPaneKey } from '@/store/slices/workspace-attention/workspace-marker-host'
import { markerTabAddressId } from '@/store/slices/workspace-attention/workspace-live-markers'
import { mainAgentState } from '../../../../../../shared/agent-status/lifecycle/main-agent-status'
import { composeWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'

export const coordinatorUnreadKeys = [
  ...agentRowFields,
  'agentStatusEpoch',
  'workspacesMarkedUnreadByUser',
  'unreadTerminalTabs',
  'unreadAgentCompletionPanes',
  'acknowledgedAgentsByPaneKey'
] as const

export function selectCoordinatorCardUnread(
  state: Pick<AppState, (typeof coordinatorUnreadKeys)[number]>,
  worktree: Worktree
): boolean | null {
  const binding = getWorkCoordinatorBinding(worktree)
  if (!binding) {
    return null
  }
  const tab = selectCoordinatorTab(state, worktree.id, binding)
  const manual =
    !!state.workspacesMarkedUnreadByUser[
      composeWorktreeHostIdentity(worktree.hostId ?? 'local', worktree.id)
    ]
  const blockedChild = getSharedWorktreeAgentRowsSelector(
    worktree.id,
    worktree.hostId
  )(state).some(
    (row) => row.lineage?.parentPaneKey && coordinatorNeedsAttention(agentRowDisplayDotState(row))
  )
  if (blockedChild) {
    return true
  }
  if (manual || !tab) {
    return manual
  }

  const marker = {
    id: tab.contentType === 'terminal' ? tab.entityId : tab.id,
    sessionId: tab.contentType === 'agent-session' ? tab.entityId : null
  }
  const pane = markerTabPaneKey(state, marker)
  const entry = state.agentStatusByPaneKey.get(pane)
  const status = entry && mainAgentState(entry)
  if (status === 'working') {
    return false
  }
  return (
    terminalTabHasUnreadActivity({
      terminalTabId: marker.id,
      completionTabId: markerTabAddressId(marker),
      unreadTerminalTabs: state.unreadTerminalTabs,
      unreadAgentCompletionPanes: state.unreadAgentCompletionPanes
    }) ||
    (status === 'done' && isAgentSubjectUnread(readAgentRowTurnRecords(state), pane))
  )
}
