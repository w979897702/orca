import { expect, it } from 'vitest'
import { openWorkBoard } from './work-board-service.mjs'
import { boardOptions, tempRoot } from './work-board-service.fixture'
it('主机重开后保留固定顺序，过滤重复、无效及已删除工作项', async () => {
  const root = await tempRoot()
  const options = boardOptions(root)
  const board = await openWorkBoard(
    root,
    { getWorktreePs: async () => ({ worktrees: [] }) },
    options
  )
  let first, second
  try {
    first = board.workItems.createItem({ title: '首页' })
    second = board.workItems.createItem({ title: '登录' })
    expect(board.getBoardPreferences()).toEqual({
      dataReviewAcks: {},
      dataReviewDispatches: {},
      pinnedWorkIds: [],
      mobilePinnedCollapsed: false
    })
    board.setDataReviewAck('2.1.5', 't3')
    board.setDataReviewAck('215', 't7')
    board.setMobilePinnedCollapsed(true)
    expect(board.setPinnedWorkIds([second.id, 42, first.id, first.id, 'missing'])).toEqual([
      second.id,
      first.id
    ])
  } finally {
    board.store.close()
  }
  const reopened = await openWorkBoard(
    root,
    { getWorktreePs: async () => ({ worktrees: [] }) },
    options
  )
  try {
    expect((await reopened.list()).pinnedWorkIds).toEqual([second.id, first.id])
    expect((await reopened.list()).dataReviewAcks).toEqual({
      215: { t3: expect.any(String), t7: expect.any(String) }
    })
    expect((await reopened.list()).mobilePinnedCollapsed).toBe(true)
    reopened.setMobilePinnedCollapsed(false)
    await reopened.deleteItem(second.id, { ifVersion: second.version })
    expect((await reopened.list()).pinnedWorkIds).toEqual([first.id])
    expect(reopened.setPinnedWorkIds([])).toEqual([])
  } finally {
    reopened.store.close()
  }
})
