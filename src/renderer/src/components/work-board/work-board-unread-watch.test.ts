import { expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import { handleWorkUnread } from './work-board-unread-watch'

it('即时返回主机未读快照，共享目录内只读取本任务的会话', () => {
  const before = useAppStore.getState()
  const workspace = makeFolderWorkspace({ id: 'tree', executionHostId: 'local', isUnread: true })
  const session = { kind: 'chat', sessionId: 'chat-a', worktreeId: 'folder:tree' } as const
  const shared = { id: 'shared', workspaceBinding: 'legacy-shared', orcaSessions: [session] }
  const exclusive = {
    id: 'exclusive',
    workspaceBinding: 'exclusive',
    orcaWorktreeIds: ['folder:tree']
  }
  const items = [exclusive, shared]
  const mine = chatPaneKey('chat-a')
  const other = chatPaneKey('chat-b')
  try {
    useAppStore.setState({
      persistedUIReady: true,
      folderWorkspaces: [workspace],
      unreadAgentCompletionPanes: { [other]: 'agent-completion' }
    })
    expect(handleWorkUnread({ kind: 'watch', items })).toEqual(['exclusive'])
    useAppStore.setState({
      folderWorkspaces: [{ ...workspace, isUnread: false }],
      unreadAgentCompletionPanes: { [mine]: 'agent-completion', [other]: 'agent-completion' }
    })
    expect(handleWorkUnread({ kind: 'watch', items })).toEqual(['shared'])
    handleWorkUnread({ kind: 'read', item: shared })
    expect(handleWorkUnread({ kind: 'watch', items })).toEqual([])
    expect(useAppStore.getState().unreadAgentCompletionPanes[other]).toBe('agent-completion')
  } finally {
    useAppStore.setState(before, true)
  }
})
