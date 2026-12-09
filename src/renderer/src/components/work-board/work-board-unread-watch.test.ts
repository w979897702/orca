import { expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import { handleWorkUnread } from './work-board-unread-watch'

it('手机跟随主机工作区和会话标记，共享目录内只读取本任务的会话', async () => {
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
    expect(await handleWorkUnread({ kind: 'watch', items })).toEqual(['exclusive'])
    const change = handleWorkUnread({ kind: 'watch', items, after: ['exclusive'] })
    useAppStore.setState({
      folderWorkspaces: [{ ...workspace, isUnread: false }],
      unreadAgentCompletionPanes: { [mine]: 'agent-completion', [other]: 'agent-completion' }
    })
    expect(await change).toEqual(['shared'])
    await handleWorkUnread({ kind: 'read', item: shared })
    expect(await handleWorkUnread({ kind: 'watch', items })).toEqual([])
    expect(useAppStore.getState().unreadAgentCompletionPanes[other]).toBe('agent-completion')
  } finally {
    useAppStore.setState(before, true)
  }
})
