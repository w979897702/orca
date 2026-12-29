import { expect, it } from 'vitest'
import { releaseStages } from '#shared/work-items/release-workflow'
import { coordinatorBoard } from './work-board-service.fixture'

it('双端并发创建同一版本总控时只准备一个空工作区，首次 FACT 复用它', async () => {
  const { board, launch } = await coordinatorBoard()
  try {
    const [first, second] = await Promise.all([
      board.ensureRelease({ version: '2.3.0' }, {}),
      board.ensureRelease({ version: '230' }, {})
    ])
    expect(first).toMatchObject({
      title: '2.3.0 版本总控',
      workflowPreset: 'release',
      groupName: '2.3.0',
      status: 'in_progress',
      workspaceBinding: 'exclusive'
    })
    expect(second.id).toBe(first.id)
    expect(second.workspaceId).toBe(first.workspaceId)
    expect(board.environments.getContext(first.id).workspace.repositories).toEqual([])
    expect(releaseStages.map((stage) => first.workflowStages[stage]?.status ?? 'idle')).toEqual([
      'idle',
      'idle',
      'idle',
      'idle',
      'idle'
    ])
    expect(() =>
      board.workItems.createItem({ title: '重复总控', workflowPreset: 'release', groupName: '230' })
    ).toThrow('该版本已有版本总控')
    const audit = await board.runFactAudit(
      { version: '230' },
      {},
      async (id: string) => (await board.openCoordinator(id, undefined, launch)).session
    )
    expect(audit.workId).toBe(first.id)
    const again = await board.ensureRelease({ version: '2.3.0' }, {})
    expect(again.id).toBe(first.id)
    expect(again.workspaceId).toBe(first.workspaceId)
    expect(again.workflowStages.fact_audit).toMatchObject({ status: 'in_progress', runCount: 1 })
    board.workItems.updateItem(first.id, { status: 'done', ifVersion: again.version })
    expect(await board.ensureRelease({ version: '230' }, {})).toMatchObject({
      id: first.id,
      status: 'done'
    })
  } finally {
    board.store.close()
  }
})

it('版本复盘复用独立工作区，投递后等待确认；单需求复用原 Work', async () => {
  const { board, launch } = await coordinatorBoard()
  const commands: string[] = []
  const dispatch = async (id: string, text: string) => {
    commands.push(text)
    return (await board.openCoordinator(id, undefined, launch, true)).session
  }
  try {
    board.calendar.saveVersion({ version: '2.1.5', releaseDate: '2026-12-07' })
    const item = board.workItems.createItem({
      title: '订阅',
      status: 'done',
      groupName: '215',
      description: '权益曝光与购买'
    })
    board.workItems.setDelivery(item.id, {
      trackingSummary: '订阅页曝光已验收',
      uiSummary: '权益页已验收'
    })
    board.workItems.createItem({ title: '取消需求', groupName: '215', status: 'canceled' })
    board.workItems.createItem({
      title: '215 版本 Fact 核对',
      groupName: '215',
      description: '忽略体检'
    })
    const request = { version: '2.1.5', today: '2026-12-10' }
    await expect(
      board.runDataReview(request, {}, async () => {
        throw new Error('未送达')
      })
    ).rejects.toThrow('未送达')
    expect(board.getBoardPreferences().dataReviewAcks).toEqual({})
    const first = await board.runDataReview(request, {}, dispatch)
    const ctx = board.environments.getContext(first.workId)
    expect(ctx.item).toMatchObject({
      title: '2.1.5 版本总控',
      workflowPreset: 'release',
      status: 'in_progress'
    })
    expect(ctx.workspace.repositories).toEqual([])
    expect(commands[0]).toContain('T+3')
    expect(commands[0]).toContain('订阅页曝光已验收')
    expect(commands[0]).toContain('权益曝光与购买')
    expect(commands[0]).toContain('权益页已验收')
    expect(commands[0]).not.toMatch(/取消需求|忽略体检/)
    expect(board.getBoardPreferences().dataReviewDispatches['215'].t3.workId).toBe(first.workId)
    board.workItems.updateItem(first.workId, { status: 'done', ifVersion: ctx.item.version })
    expect(await board.runDataReview({ ...request, version: '215' }, {}, dispatch)).toMatchObject(
      first
    )
    expect(board.workItems.getItem(first.workId).item.status).toBe('done')
    expect((await board.runDataReview({ version: '216' }, {}, dispatch)).workId).not.toBe(
      first.workId
    )
    const count = board.workItems.getSnapshot().items.length
    expect((await board.runDataReview({ workId: item.id }, {}, dispatch)).workId).toBe(item.id)
    expect(board.workItems.getSnapshot().items.length).toBe(count)
    expect(board.workItems.getItem(item.id).item.status).toBe('done')
    expect(commands.at(-1)).toContain('work 模式')
  } finally {
    board.store.close()
  }
})
