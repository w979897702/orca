import { expect, it } from 'vitest'
import { isCoordinatorOnlyNews } from '../../../shared/orchestration/workers/dispatched-worker-attention'
import type { AgentStatusOrchestrationContext } from '../../../shared/agent-status/contracts/agent-status-types'
import { applyAgentAttention, resolveAgentAttention } from './agent-attention-policy'

function receiveTurn(
  viewed: boolean,
  settlesTurn: boolean,
  orchestration?: AgentStatusOrchestrationContext
): string[] {
  const decision = resolveAgentAttention(
    {
      subject: { workspaceId: 'workspace', surfaceKey: 'pane' },
      reason: settlesTurn ? 'agent-completion' : 'terminal-bell',
      settlesTurn,
      hasFreshActivityEvidence: true,
      coordinatorOnlyNews: isCoordinatorOnlyNews(orchestration)
    },
    {
      isWorkspaceMuted: () => false,
      hasLiveSession: () => true,
      admitSurface: () => ({ admitted: true, groupId: 'tab' }),
      isWorkspaceActive: () => true,
      isWorkspaceViewed: () => viewed,
      isSurfaceViewed: () => viewed,
      resolveViewedSubjectKey: () => 'pane'
    }
  )
  const events: string[] = []
  applyAgentAttention(decision, {
    unread: () => events.push('unread'),
    requestDelivery: () => events.push('delivery')
  })
  return events
}

it('正在查看的会话不投递完成、提问或终端响铃', () => {
  const coordinator = { taskId: 'task', dispatchId: 'self' }
  expect(receiveTurn(true, true, coordinator)).toEqual([])
  expect(receiveTurn(true, false, coordinator)).toEqual([])
  expect(receiveTurn(false, true, coordinator)).toEqual(['unread', 'delivery'])
})

it('子 Worker 的消息只交给主控', () => {
  const worker = { taskId: 'task', dispatchId: 'child' }
  expect(receiveTurn(false, true, { ...worker, parentPaneKey: 'coordinator' })).toEqual([])
  expect(receiveTurn(false, true, { ...worker, parentTerminalHandle: 'parent' })).toEqual([])
})
