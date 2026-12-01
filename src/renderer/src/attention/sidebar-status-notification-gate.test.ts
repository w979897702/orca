// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import * as workspacePersistence from '@/store/slices/worktrees/metadata/worktree-meta-persist'
import { makeTab } from '@/store/terminals/testing/terminal-tab.test-fixture'
import { dispatchTerminalNotification } from '@/components/terminal-pane/notifications/dispatch-terminal-notification'
import { selectWorktreeActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import { observeSidebarNotificationTransitions } from './sidebar-status-notification-gate'
import type { NotificationDispatchRequest } from '../../../shared/notifications/notification-settings-types'

const deliveries = vi.hoisted((): NotificationDispatchRequest[] => [])
vi.mock('./agent-attention-notification-delivery', () => ({
  readAgentAttentionNotificationSound: () => ({}),
  deliverAgentAttentionNotification: (request: NotificationDispatchRequest) =>
    deliveries.push(request)
}))

const id = 'repo::/test'
const lead = 'lead:00000000-0000-4000-8000-000000000001'
const child = 'child:00000000-0000-4000-8000-000000000002'
let stop: () => void
let at: number

beforeEach(() => {
  vi.spyOn(workspacePersistence, 'persistWorktreeMeta').mockResolvedValue(undefined)
  at = Date.now() - 100
  useAppStore.setState({
    activeWorktreeId: null,
    worktreesByRepo: { repo: [makeWorktree({ id, repoId: 'repo', hostId: 'local' })] },
    tabsByWorktree: {
      [id]: ['lead', 'child'].map((tabId) => makeTab({ id: tabId, worktreeId: id }))
    },
    ptyIdsByTabId: { lead: ['pty-lead'], child: ['pty-child'] },
    unreadAgentCompletionPanes: {},
    unreadTerminalTabs: {},
    workspacesMarkedUnreadByUser: {},
    workspaceUnreadRaisedByMarkers: {}
  })
  stop = observeSidebarNotificationTransitions()
})

afterEach(() => {
  stop()
  useAppStore.getState().dropAgentStatus(lead)
  useAppStore.getState().dropAgentStatus(child)
  deliveries.length = 0
  vi.restoreAllMocks()
})

function report(pane: string, state: 'working' | 'done') {
  useAppStore
    .getState()
    .setAgentStatus(
      pane,
      { state, prompt: '测试', agentType: 'codex' },
      'Codex',
      { updatedAt: ++at, stateStartedAt: at },
      { worktreeId: id, tabId: pane.split(':')[0] }
    )
}

function complete(label: string) {
  return dispatchTerminalNotification(id, {
    source: 'agent-task-complete',
    agentCompletionSource: 'process-exit',
    paneKey: lead,
    terminalTitle: label
  })
}

it('终端标题先离开运行中、未读稍后写入时仍投递', async () => {
  const title = (value: string) =>
    useAppStore.setState((state) => ({
      tabsByWorktree: {
        [id]: state.tabsByWorktree[id].map((tab) =>
          tab.id === 'lead' ? { ...tab, title: value } : tab
        )
      }
    }))
  title('⠋ Claude Code')
  expect(selectWorktreeActivityStatus(useAppStore.getState(), id)).toBe('working')
  title('✳ Claude Code')
  await Promise.resolve()
  expect(selectWorktreeActivityStatus(useAppStore.getState(), id)).toBe('active')
  expect(useAppStore.getState().worktreesByRepo.repo[0].isUnread).toBe(false)
  expect(complete('标题结束')).toBe(true)
  await Promise.resolve()
  expect(deliveries.map((item) => item.terminalTitle)).toEqual(['标题结束'])
})

it('完成先到时等工作区最后一个会话结束，同一次运行只投递一次', async () => {
  report(lead, 'working')
  report(child, 'working')
  expect(complete('第一轮')).toBe(true)
  report(lead, 'done')
  expect(selectWorktreeActivityStatus(useAppStore.getState(), id)).toBe('working')
  await Promise.resolve()
  expect(deliveries).toHaveLength(0)

  report(child, 'done')
  await Promise.resolve()
  expect(complete('重复结束')).toBe(false)
  expect(deliveries.map((item) => item.terminalTitle)).toEqual(['第一轮'])
})

it.each(['子会话仍在运行', '子会话刚结束'] as const)(
  '%s时唤醒主控会取消上一轮通知',
  async (wake) => {
    report(lead, 'working')
    report(child, 'working')
    report(lead, 'done')
    expect(complete('旧结果')).toBe(true)
    if (wake === '子会话刚结束') {
      report(child, 'done')
    }
    report(lead, 'working')
    if (wake === '子会话仍在运行') {
      report(child, 'done')
    }
    report(lead, 'done')
    await Promise.resolve()
    expect(deliveries).toHaveLength(0)
    expect(complete('新结果')).toBe(true)
    await Promise.resolve()
    expect(deliveries.map((item) => item.terminalTitle)).toEqual(['新结果'])
  }
)

it('原会话读回执取消待发通知，即使另一会话仍有未读', async () => {
  report(lead, 'working')
  report(child, 'working')
  report(lead, 'done')
  expect(complete('已查看')).toBe(true)
  useAppStore.getState().markAgentAttentionUnread({
    workspaceId: id,
    subjectKey: child,
    groupId: 'child',
    reason: 'agent-completion'
  })
  useAppStore
    .getState()
    .readOnScreenAttention(
      { workspaceIds: [id], targets: [{ worktreeId: id, tabId: 'lead' }] },
      { screenArrived: true, markersRead: true }
    )
  expect(useAppStore.getState().unreadAgentCompletionPanes[lead]).toBeUndefined()
  report(child, 'done')
  await Promise.resolve()
  expect(deliveries).toHaveLength(0)
})

it('手动未读、恢复标记、空闲时的完成和无自身未读的 BEL 都不占用通知', async () => {
  useAppStore.getState().setWorkspaceUnreadByUser(id, true, 'local')
  expect(useAppStore.getState().worktreesByRepo.repo[0].isUnread).toBe(true)
  useAppStore.setState({ unreadTerminalTabs: { lead: true } })
  expect(complete('没有运行过')).toBe(false)
  report(child, 'working')
  report(child, 'done')
  expect(complete('其他会话的运行')).toBe(false)
  const bell = { source: 'terminal-bell', paneKey: child } as const
  expect(dispatchTerminalNotification(id, bell)).toBe(false)
  useAppStore.getState().markTerminalBell({ worktreeId: id, tabId: 'child', paneKey: child })
  expect(dispatchTerminalNotification(id, bell)).toBe(false)
  report(child, 'working')
  expect(dispatchTerminalNotification(id, bell)).toBe(false)
  report(child, 'done')
  await Promise.resolve()
  expect(deliveries).toHaveLength(0)
})

it('运行期间发生且留下未读的终端 BEL 随侧栏转为未读投递', async () => {
  report(lead, 'working')
  useAppStore.getState().markTerminalBell({ worktreeId: id, tabId: 'lead', paneKey: lead })
  report(lead, 'done')
  expect(dispatchTerminalNotification(id, { source: 'terminal-bell', paneKey: lead })).toBe(true)
  await Promise.resolve()
  expect(deliveries.map((item) => item.source)).toEqual(['terminal-bell'])
})
