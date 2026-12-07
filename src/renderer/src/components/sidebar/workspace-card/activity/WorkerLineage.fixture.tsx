import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import WorktreeCardAgents from './WorktreeCardAgents'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'

const workspaceId = 'fixture-repo::/fixture/workspace'
const now = 1_792_983_600_000
const tabs: Tab[] = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
].map((entityId, index) => ({
  id: index === 0 ? 'reserved-chat-tab' : 'worker-chat-tab:history-1',
  entityId,
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  worktreeId: workspaceId,
  groupId: 'fixture-group',
  executionHostId: 'local',
  label: 'Chat',
  customLabel: null,
  color: null,
  sortOrder: index,
  createdAt: now
}))
const [parent, child] = tabs.map((tab) => chatPaneKey(tab.entityId))
const entries: AgentStatusEntry[] = [parent, child].map((paneKey, index) => ({
  paneKey,
  worktreeId: workspaceId,
  agentType: 'codex',
  state: 'working',
  prompt: index === 0 ? 'Coordinate the release checks' : 'Verify the worker result',
  updatedAt: now,
  stateStartedAt: now,
  stateHistory: [],
  ...(index === 1
    ? { orchestration: { taskId: 'task', dispatchId: 'dispatch', parentPaneKey: parent } }
    : {})
}))
export const nestedChatWorker = defineFixture({
  width: 380,
  store: {
    agentActivityDisplayMode: 'compact',
    unifiedTabsByWorktree: { [workspaceId]: tabs },
    agentStatusByPaneKey: acceptedAgentStatuses(entries.map((entry) => [entry.paneKey, entry]))
  },
  render: () => (
    <div className="flex flex-col gap-0.5 bg-sidebar p-2 text-sidebar-foreground">
      <WorktreeCardAgents worktreeId={workspaceId} />
    </div>
  )
})

// 同一组会话分别呈现默认折叠和子对话失败时的提醒。
function coordinatorFixture(blocked: boolean) {
  const status = entries.map((entry, index): AgentStatusEntry =>
    blocked && index === 1
      ? {
          ...entry,
          state: 'done',
          mainAgent: { state: 'done', outcome: 'failure', stateStartedAt: now }
        }
      : entry
  )
  return defineFixture({
    width: 380,
    store: {
      ...nestedChatWorker.store,
      worktreesByRepo: {
        'fixture-repo': [
          {
            id: workspaceId,
            repoId: 'fixture-repo',
            path: '/fixture/workspace',
            head: 'main',
            branch: 'main',
            isBare: false,
            isMainWorktree: true,
            displayName: '示例',
            comment: '',
            linkedIssue: null,
            linkedPR: null,
            linkedLinearIssue: null,
            isArchived: false,
            isUnread: false,
            isPinned: false,
            sortOrder: 0,
            lastActivityAt: now,
            coordinatorKey: `orca:chat:${tabs[0].entityId}`
          }
        ]
      },
      agentStatusByPaneKey: acceptedAgentStatuses(status.map((entry) => [entry.paneKey, entry]))
    },
    render: nestedChatWorker.render
  })
}
export const coordinatorCollapsed = coordinatorFixture(false)
export const coordinatorChildFailed = coordinatorFixture(true)
