// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { openDetectedFilePath } from '@/components/terminal-pane/links/files/terminal-file-open-routing'
import { createNativeChatFileHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { NativeChatWorkBoardContext } from './native-chat-link-click-context'
import { useNativeChatExplicitFileOpener } from './use-native-chat-file-link-click'

vi.mock('@/components/terminal-pane/links/files/terminal-file-open-routing', () => ({
  openDetectedFilePath: vi.fn()
}))

afterEach(cleanup)

it.each([true, false])('任务中心状态 %s 对应的文件打开方式', (workBoard) => {
  const { result } = renderHook(
    () =>
      useNativeChatExplicitFileOpener({
        worktreeId: 'w',
        worktreePath: '/repo',
        runtimeEnvironmentId: null
      }),
    {
      wrapper: ({ children }) => (
        <NativeChatWorkBoardContext value={workBoard}>{children}</NativeChatWorkBoardContext>
      )
    }
  )
  result.current!.open(createNativeChatFileHref('src/index.ts', 'literal'), {
    destination: 'editor'
  })
  const call = vi.mocked(openDetectedFilePath).mock.lastCall!
  expect([call[0], call[3].openWithSystemDefault, call[3].explicitDestination]).toEqual([
    '/repo/src/index.ts',
    workBoard ? 'required' : false,
    workBoard ? undefined : 'editor'
  ])
})
