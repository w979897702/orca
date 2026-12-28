import { expect, it } from 'vitest'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { mainTrackStages } from '../../../../shared/work-items/workflow-stages'
import { trackSuggestion } from './work-stage-labels'
import { commandIndicator } from './work-board-command-items'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import { useAppStore } from '@/store'
import { hasWorkUnread } from './work-board-unread'
import type { Item } from './work-board-rpc'

it('仅本 Work 未读亮点，真实运行中优先转圈', () => {
  const session = {
    kind: 'chat',
    sessionId: 'chat-a',
    worktreeId: 'tree-a',
    title: '验收'
  } as const
  const item: Item = {
    id: 'a',
    identifier: 'WORK-A',
    title: '验收',
    priority: 'none',
    status: 'in_review',
    orcaSessions: [session],
    description: '',
    groupName: null,
    assignee: 'user',
    workflowPreset: 'standard',
    workflowStages: {},
    autoPilotUntil: null,
    deliverySummary: null,
    crossReviewMode: 'auto',
    version: 1,
    workspaceId: null,
    workspaceBinding: 'none',
    todoTotal: 0,
    todoCount: 0
  }
  const state = useAppStore.getState()
  const unread = {
    ...state,
    unreadAgentCompletionPanes: { [chatPaneKey('chat-a')]: 'agent-completion' as const }
  }
  expect(commandIndicator(item, {}, hasWorkUnread(state, item))).toBeNull()
  expect(commandIndicator(item, {}, hasWorkUnread(unread, item))).toBe('attention')
  expect(
    hasWorkUnread(unread, { ...item, orcaSessions: [{ ...session, sessionId: 'chat-b' }] })
  ).toBe(false)
  expect(commandIndicator({ ...item, waiting: true }, {}, false)).toBeNull()
  expect(
    commandIndicator(
      { ...item, display: { status: 'todo', pendingQuestionThreadIds: ['question'] } },
      {},
      false
    )
  ).toBeNull()
  const url = 'https://github.com/example/repo/pull/1'
  const withPr = { ...item, deliverySummary: { prUrls: [url] } }
  const prs = {
    [url]: {
      url,
      needsAttention: true,
      ciState: 'failing',
      state: 'OPEN',
      reviewState: 'pending',
      failedChecks: ['build'],
      commentCount: 0,
      fetchedAt: ''
    }
  } satisfies WorkPrStatuses
  expect(commandIndicator(withPr, prs, false)).toBeNull()
  expect(commandIndicator({ ...item, status: 'in_progress' }, {}, false)).toBeNull()
  expect(
    commandIndicator(
      {
        ...withPr,
        status: 'in_progress',
        display: { status: 'in_progress', runningCount: 1 },
        waiting: true
      },
      prs,
      true
    )
  ).toBe('working')
  for (const status of ['done', 'canceled'] as const) {
    expect(commandIndicator({ ...item, status, waiting: true }, {}, true)).toBeNull()
  }
})

it('展开当前推荐阶段时保留进度摘要，只让详情提供运行操作', () => {
  const done = { status: 'done' } as const
  const item = {
    workflowPreset: 'standard',
    workflowStages: {
      prd_design_review: done,
      tech_design: done,
      implement: done,
      feature_test: done,
      ui_acceptance: done
    }
  } as const
  const stages = mainTrackStages(item)
  const action = { next: 'fact_audit', run: 'fact_audit' }
  expect(trackSuggestion(item, stages, null)).toEqual(action)
  expect(trackSuggestion(item, stages, 'fact_audit')).toEqual({
    next: 'fact_audit',
    run: undefined
  })
  expect(trackSuggestion(item, stages, 'ui_acceptance')).toEqual(action)
  expect(
    trackSuggestion(
      { ...item, workflowStages: { ...item.workflowStages, fact_audit: { status: 'skipped' } } },
      stages,
      'fact_audit'
    ).run
  ).toBe('review_deliver')
})
