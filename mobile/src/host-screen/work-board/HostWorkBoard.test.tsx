import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { Modal } from 'react-native'
import { MobileWorkBoard } from '../../work-board/MobileWorkBoard'
import { chatPaneKey } from '../../../../src/shared/agent-session/view/chat-pane-address'
import { hostSessionHref } from '../workspace-actions/host-session-href'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import HostWorkBoard from './HostWorkBoard'

const platform = vi.hoisted(() => ({ OS: 'ios' }))
vi.mock('react-native', () => ({ Modal: 'Modal', Platform: platform }))
vi.mock('../../work-board/MobileWorkBoard', () => ({ MobileWorkBoard: () => null }))
vi.mock('../../navigation/use-back-claim', () => ({ useBackClaim: () => {} }))
vi.mock('../../i18n/use-mobile-translation', () => ({ useMobileTranslation: () => null }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ refetch: async () => {} }) }))

it.each(['ios', 'android', 'web'] as const)('%s 关闭任务中心后只打开一次主控', async (os) => {
  platform.OS = os
  const worktreeId = 'repo/a b'
  const sessionId = 'fixture-chat'
  const client = createFakeRpcClient()
  client.sendRequest = async (method) => ({
    id: method,
    ok: true,
    result:
      method === 'mobileRelay.workBoard.openCoordinator'
        ? { session: { kind: 'chat', worktreeId, sessionId } }
        : { ok: true, workspaceId: worktreeId, sessionId, agent: 'codex', readable: true }
  })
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
        reconnect: null,
        onOpen: open,
        onBack: () => {}
      })
    )
  })
  try {
    const modal = () => view.root.findByType(Modal)
    expect(modal().props.visible).toBe(true)
    await act(async () => {
      await view.root
        .findByType(MobileWorkBoard)
        .props.onOpenCoordinator({ id: 'task' }, () => true)
      expect(open).not.toHaveBeenCalled()
    })
    expect(modal().props.visible).toBe(false)
    if (os === 'ios') {
      expect(open).not.toHaveBeenCalled()
    }
    act(() => {
      modal().props.onDismiss()
      modal().props.onDismiss()
    })
    expect(open.mock.calls).toEqual([[worktreeId, chatPaneKey(sessionId)]])
    expect(hostSessionHref('desktop', worktreeId, open.mock.calls[0]![1])).toBe(
      '/h/desktop/session/repo%2Fa%20b?paneKey=' + encodeURIComponent(chatPaneKey(sessionId))
    )
  } finally {
    act(() => view.unmount())
  }
})
