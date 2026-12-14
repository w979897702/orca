// @vitest-environment happy-dom

import { render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { WorktreeStatus } from '../../../../../../shared/worktree/row-display/worktree-status-rollup'
import { WorktreeCardStatusSlot } from './WorktreeCardStatusSlot'

const worktreeId = 'repo::/wt'

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function renderUnreadClassicSlot(status: WorktreeStatus): HTMLElement {
  return render(
    <TooltipProvider>
      <WorktreeCardStatusSlot
        worktreeId={worktreeId}
        status={status}
        showStatus
        showUnreadAction
        isUnread
        unreadTooltip="Mark read"
        onToggleUnread={() => {}}
        onPointerDown={() => {}}
      />
    </TooltipProvider>
  ).container
}

it('运行中的经典卡片显示运行圈，隐藏未读蓝点', () => {
  const container = renderUnreadClassicSlot('working')
  expect(container.querySelector('button [data-agent-spinner]')).not.toBeNull()
  expect(container.querySelector('button [data-worktree-unread-alert]')).toBeNull()
})

it('待授权的未读卡片只显示未读蓝点', () => {
  const container = renderUnreadClassicSlot('permission')
  expect(container.querySelector('button svg.text-agent-question')).toBeNull()
  expect(container.querySelector('button [data-worktree-unread-alert]')).not.toBeNull()
})

it('后台监控中的未读卡片显示未读蓝点', () => {
  const container = renderUnreadClassicSlot('monitoring')
  expect(container.querySelector('button > svg.text-unread-bell')).toBeNull()
  expect(container.querySelector('button [data-worktree-unread-alert]')).not.toBeNull()
})

it('虚拟机已暂停时显示未读蓝点', () => {
  useAppStore.setState({
    ephemeralVmRuntimesByWorkspaceId: {
      [worktreeId]: {
        id: 'runtime-wt',
        workspaceId: worktreeId,
        status: 'suspended',
        runtimeEnvironmentId: 'env-wt',
        canSuspend: true
      }
    }
  })
  const container = renderUnreadClassicSlot('working')
  expect(container.querySelector('button > svg.text-unread-bell')).toBeNull()
  expect(container.querySelector('button [data-worktree-unread-alert]')).not.toBeNull()
})

it('已读卡片有待处理的浏览器提示时保留标为未读操作且不显示蓝点', () => {
  const { container } = render(
    <TooltipProvider>
      <WorktreeCardStatusSlot
        worktreeId={worktreeId}
        status="active"
        showStatus
        showUnreadAction
        isUnread={false}
        hasHeldBrowserPrompt
        unreadTooltip="Mark unread"
        onToggleUnread={() => {}}
        onPointerDown={() => {}}
      />
    </TooltipProvider>
  )
  const button = container.querySelector('button')
  expect(button?.getAttribute('aria-label')).toBe('Mark as unread')
  expect(container.querySelector('button [data-worktree-unread-alert]')).toBeNull()
  expect(container.querySelector('button > svg.text-unread-bell')).toBeNull()
})
