import { expect, it } from 'vitest'
import { isCoordinatorOnlyNews } from '../../../shared/orchestration/workers/dispatched-worker-attention'
import type { AgentStatusOrchestrationContext } from '../../../shared/agent-status/contracts/agent-status-types'
import { applyAgentAttention, resolveAgentAttention } from './agent-attention-policy'

function receiveTurn(
  viewed: boolean,
  needsInput: boolean,
  orchestration?: AgentStatusOrchestrationContext
): string[] {
  const decision = resolveAgentAttention(
    {
      subject: { workspaceId: 'workspace', surfaceKey: 'pane' },
      reason: 'agent-completion',
      settlesTurn: true,
      hasFreshActivityEvidence: true,
      needsInput,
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

it('完成时只有产生未读才投递，主控正在查看会话时仍可收到提问', () => {
  const coordinator = { taskId: 'task', dispatchId: 'self' }
  expect(receiveTurn(true, false)).toEqual([])
  expect(receiveTurn(false, false, coordinator)).toEqual(['unread', 'delivery'])
  expect(receiveTurn(true, true, coordinator)).toEqual(['delivery'])
})

it('子 Worker 的完成和提问都只交给主控', () => {
  const worker = { taskId: 'task', dispatchId: 'child' }
  expect(receiveTurn(false, false, { ...worker, parentPaneKey: 'coordinator' })).toEqual([])
  expect(receiveTurn(false, true, { ...worker, parentTerminalHandle: 'parent' })).toEqual([])
})
