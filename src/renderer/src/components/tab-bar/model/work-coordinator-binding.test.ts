// @vitest-environment happy-dom
import { act, renderHook, cleanup, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { useCoordinatorCardUnread } from '@/components/sidebar/workspace-card/activity/use-coordinator-card-status'
import { selectCoordinatorCardUnread } from '@/components/sidebar/workspace-card/activity/coordinator-card-unread'
import { useWorkCoordinatorBinding } from './use-work-coordinator-binding'
import {
  getWorkCoordinatorBinding,
  refreshWorkCoordinatorBinding
} from './work-coordinator-binding'

const read = vi.hoisted(() => vi.fn<() => Promise<{ content: string }>>())
vi.mock('@/runtime/files/reads/runtime-file-read-client', () => ({ readRuntimeFileContent: read }))
vi.mock('../create-entry/tab-create-entry-local-path', () => ({
  getTabEntryFileOperationContext: () => ({})
}))
const wt = makeWorktree({ id: 'repo::/tmp/wt', repoId: 'repo', hostId: 'local' })
const key = 'orca:chat:00000000-0000-0000-0000-000000000001'

afterEach(cleanup)

it('多个订阅共享读取，全部卸载后重挂首帧仍保留已读，刷新失败不清除绑定', async () => {
  useAppStore.setState({ worktreesByRepo: { repo: [wt] } })
  read.mockResolvedValueOnce({ content: `- Orca 主控：\`${key}\`。` })
  const both = renderHook(() => [useWorkCoordinatorBinding(wt.id), useCoordinatorCardUnread(wt)])
  await waitFor(() => expect(both.result.current[1]).toBe(false))
  expect(read).toHaveBeenCalledTimes(1)
  both.unmount()
  expect(getWorkCoordinatorBinding(wt.id, 'local')?.key).toBe(key)
  expect(selectCoordinatorCardUnread(useAppStore.getState(), wt)).toBe(false)
  read.mockRejectedValue(new Error('EBUSY'))
  const card = renderHook(() => useCoordinatorCardUnread(wt))
  expect(card.result.current).toBe(false)
  const tabs = renderHook(() => useWorkCoordinatorBinding(wt.id))
  await act(async () => {})
  tabs.unmount()
  expect(card.result.current).toBe(false)
  expect(getWorkCoordinatorBinding(wt.id, 'local')?.key).toBe(key)
  read.mockResolvedValueOnce({ content: '# 工作区说明' })
  renderHook(() => useWorkCoordinatorBinding(wt.id))
  await waitFor(() => expect(card.result.current).toBeNull())
  expect(getWorkCoordinatorBinding(wt.id, 'local')).toBeNull()
})

it('新路径取代旧请求，ENOENT 清除新路径的绑定', async () => {
  const id = 'changed-path'
  let finish!: (key: string) => void
  const old = refreshWorkCoordinatorBinding(
    id,
    'local',
    '/old',
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  await refreshWorkCoordinatorBinding(id, 'local', '/new', async () => key)
  finish('obsolete')
  await old
  expect(getWorkCoordinatorBinding(id, 'local')?.key).toBe(key)
  await refreshWorkCoordinatorBinding(id, 'local', '/new', async () => {
    throw Object.assign(new Error('文件不存在'), { code: 'ENOENT' })
  })
  expect(getWorkCoordinatorBinding(id, 'local')).toBeNull()
})
