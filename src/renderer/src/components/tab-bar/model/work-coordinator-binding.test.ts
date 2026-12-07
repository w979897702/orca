import { expect, it } from 'vitest'
import { isCoordinatorTab } from './work-coordinator-binding'
import { makeStructuredChatTab } from '@/store/slices/tabs/tab-group.test-fixture'
it('相同会话 ID 只匹配绑定所属宿主', () => {
  const tab = makeStructuredChatTab({
    id: 'tab',
    entityId: 'chat',
    worktreeId: 'workspace',
    executionHostId: 'local'
  })
  expect(isCoordinatorTab(tab, { key: 'orca:chat:chat', host: 'local' })).toBe(true)
  expect(isCoordinatorTab(tab, { key: 'orca:chat:chat', host: 'runtime:other' })).toBe(false)
})
