import { createElement, type ComponentProps } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { hostSessionHref } from '../workspace-actions/host-session-href'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import HostWorkBoard from './HostWorkBoard'

vi.mock('../../work-board/MobileWorkBoard', () => ({ MobileWorkBoard: () => null }))
vi.mock('../../i18n/use-mobile-translation', () => ({ useMobileTranslation: () => null }))
const { listen } = vi.hoisted(() => ({
  listen: vi.fn((_name: string, _listener: (state: string) => void) => ({ remove: vi.fn() }))
}))
vi.mock('react-native', () => ({ AppState: { addEventListener: listen } }))

function boardView(cache: QueryClient, props: ComponentProps<typeof HostWorkBoard>) {
  return createElement(QueryClientProvider, { client: cache }, createElement(HostWorkBoard, props))
}

it.each([true, false])(
  '点击工作项打开主控，固定与取消固定写回同一主机（已绑定 %s）',
  async (bound) => {
    const worktreeId = 'repo/a b'
    const sessionId = 'fixture-chat'
    const cache = new QueryClient()
    const snapshot = { items: [], unreadScopeVersion: 1 }
    cache.setQueryData(['work-board', 'desktop'], snapshot)
    cache.setQueryData(['work-board-unread', 'desktop', 1], ['task'])
    const client = createFakeRpcClient()
    client.sendRequest = vi.fn(async (method: string, params?: unknown) => {
      if (method === 'mobileRelay.workBoard.unread.watch') {
        throw new Error('Promise settlement wait timed out')
      }
      let result: unknown = {
        ok: true,
        workspaceId: worktreeId,
        sessionId,
        agent: 'codex',
        readable: true
      }
      if (method === 'mobileRelay.workBoard') {
        result = snapshot
      } else if (method === 'mobileRelay.workBoard.openCoordinator') {
        result = { session: { kind: 'chat', worktreeId, sessionId } }
      } else if (
        method === 'mobileRelay.workBoard.pins.set' &&
        params &&
        typeof params === 'object'
      ) {
        result =
          'mobilePinnedCollapsed' in params
            ? { mobilePinnedCollapsed: params.mobilePinnedCollapsed }
            : { pinnedWorkIds: 'ids' in params ? params.ids : [] }
      }
      return { id: method, ok: true as const, result }
    })
    const open = vi.fn()
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        boardView(cache, {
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
      cache.clear()
    }
  }
)

it('合并工作区推送，回到前台或重新聚焦时刷新任务和未读状态', async () => {
  vi.useFakeTimers()
  const cache = new QueryClient()
  const client = createFakeRpcClient()
  const snapshot = { items: [], unreadScopeVersion: 1 }
  const reads: string[] = []
  client.sendRequest = async (method) => {
    reads.push(method)
    return { id: method, ok: true, result: method === 'mobileRelay.workBoard' ? snapshot : [] }
  }
  const props = {
    hostId: 'desktop',
    client,
    connected: true,
    hostName: '主机',
    subscribed: true,
    authFailed: false,
    reconnect: null,
    onOpen: vi.fn()
  }
  const board = 'mobileRelay.workBoard'
  const unread = 'mobileRelay.workBoard.unread.watch'
  cache.setQueryData(['work-board', props.hostId], snapshot)
  let view!: ReactTestRenderer
  try {
    await act(async () => {
      view = create(boardView(cache, props))
    })
    reads.length = 0
    const stream = client.streams.find(
      (entry) => entry.method === 'runtime.clientEvents.subscribe'
    )!
    stream.emit({ type: 'worktreeRowsChanged' })
    stream.emit({ type: 'worktreeRowsChanged' })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(249)
    })
    expect(reads).not.toContain(board)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(reads.filter((method) => method === board)).toHaveLength(1)

    reads.length = 0
    await act(async () => {
      listen.mock.lastCall![1]('active')
    })
    expect(reads).toContain(board)
    expect(reads).toContain(unread)

    stream.emit({ type: 'worktreeRowsChanged' })
    await act(async () => {
      view.update(boardView(cache, { ...props, subscribed: false }))
    })
    reads.length = 0
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    expect(reads).toEqual([])
    expect(stream.unsubscribes).toBe(1)
    await act(async () => {
      view.update(boardView(cache, props))
    })
    expect(reads).toContain(board)
    expect(reads).toContain(unread)
  } finally {
    act(() => view?.unmount())
    cache.clear()
    vi.useRealTimers()
  }
})
