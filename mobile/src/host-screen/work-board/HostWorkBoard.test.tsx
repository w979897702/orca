import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { hostSessionHref } from '../workspace-actions/host-session-href'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import HostWorkBoard from './HostWorkBoard'

vi.mock('../../work-board/MobileWorkBoard', () => ({ MobileWorkBoard: () => null }))
vi.mock('../../i18n/use-mobile-translation', () => ({ useMobileTranslation: () => null }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({
    data: queryKey[0] === 'work-board' ? { unreadScopeVersion: 1 } : ['task'],
    error:
      queryKey[0] === 'work-board-unread' ? new Error('Promise settlement wait timed out') : null,
    refetch: async () => {}
  }),
  useQueryClient: () => ({
    cancelQueries: async () => {},
    setQueryData: () => {},
    invalidateQueries: async () => {}
  })
}))

it.each([true, false])(
  '点击工作项打开主控，固定与取消固定写回同一主机（已绑定 %s）',
  async (bound) => {
    const worktreeId = 'repo/a b'
    const sessionId = 'fixture-chat'
    const client = createFakeRpcClient()
    client.sendRequest = vi.fn(async (method: string, params?: unknown) => ({
      id: method,
      ok: true as const,
      result:
        method === 'mobileRelay.workBoard.pins.set'
          ? params && typeof params === 'object' && 'mobilePinnedCollapsed' in params
            ? { mobilePinnedCollapsed: params.mobilePinnedCollapsed }
            : {
                pinnedWorkIds:
                  params && typeof params === 'object' && 'ids' in params ? params.ids : []
              }
          : method === 'mobileRelay.workBoard.openCoordinator'
            ? { session: { kind: 'chat', worktreeId, sessionId } }
            : { ok: true, workspaceId: worktreeId, sessionId, agent: 'codex', readable: true }
    }))
    const open = vi.fn()
    let view!: ReactTestRenderer
    act(() => {
      view = create(
        createElement(HostWorkBoard, {
          hostId: 'desktop',
          client,
          connected: true,
          hostName: '主机',
          authFailed: false,
          subscribed: true,
          reconnect: null,
          onOpen: open
        })
      )
    })
    try {
      await act(async () => {
        const board = view.root.findByType(MobileWorkBoard)
        expect(board.props.error).toBeNull()
        expect(board.props.unreadIds.has('task')).toBe(true)
        await board.props.onOpenCoordinator(
          { id: 'task', coordinator: bound ? { kind: 'chat', worktreeId, sessionId } : undefined },
          () => true
        )
        await board.props.onOpenCoordinator(
          { id: '已取消', coordinator: { kind: 'chat', worktreeId, sessionId } },
          () => false
        )
        await board.props.onSetPins(['task'])
        await board.props.onSetPins([])
        await board.props.onSetPinnedCollapsed(true)
      })
      expect(client.sendRequest).toHaveBeenCalledWith(
        'mobileRelay.workBoard.pins.set',
        { ids: ['task'] },
        { failWhenDisconnected: true }
      )
      expect(client.sendRequest).toHaveBeenCalledWith(
        'mobileRelay.workBoard.pins.set',
        { ids: [] },
        { failWhenDisconnected: true }
      )
      expect(client.sendRequest).toHaveBeenCalledWith(
        'mobileRelay.workBoard.pins.set',
        { mobilePinnedCollapsed: true },
        { failWhenDisconnected: true }
      )
      expect(client.sendRequest).toHaveBeenCalledWith(
        'mobileRelay.workBoard.read',
        { id: 'task' },
        { failWhenDisconnected: true }
      )
      expect(client.sendRequest).not.toHaveBeenCalledWith(
        'mobileRelay.workBoard.read',
        { id: '已取消' },
        expect.anything()
      )
      const openRequests = vi
        .mocked(client.sendRequest)
        .mock.calls.filter(([method]) => method === 'mobileRelay.workBoard.openCoordinator')
      expect(openRequests).toHaveLength(bound ? 0 : 1)
      expect(open.mock.calls).toEqual([[worktreeId, chatPaneKey(sessionId)]])
      expect(hostSessionHref('desktop', worktreeId, open.mock.calls[0]![1])).toBe(
        '/h/desktop/session/repo%2Fa%20b?paneKey=' + encodeURIComponent(chatPaneKey(sessionId))
      )
    } finally {
      act(() => view.unmount())
    }
  }
)
