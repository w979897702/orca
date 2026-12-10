import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { coordinatorBoard, tempRoot } from './work-board-service.fixture'

it('体检按版本复用空工作区与主控，预检汇聚同版本的分支和 PR', async () => {
  const { board, launch, launches } = await coordinatorBoard()
  const mobile = await tempRoot('mobile repo ')
  const commands: string[] = []
  const dispatch = async (id: string, instruction: string) => {
    commands.push(instruction)
    return (await board.openCoordinator(id, undefined, launch)).session
  }
  const audit = (version: string) => board.runFactAudit({ version }, {}, dispatch)
  try {
    await expect(audit('215')).rejects.toThrow(
      '未在仓库配置中找到本地 mobile 仓库，请先在仓库页登记'
    )
    board.store.createRepository({
      id: 'mobile',
      name: 'Mobile',
      remoteUrl: 'https://github.com/demo/mobile',
      defaultBranch: 'main',
      sourcePath: mobile,
      sourceType: 'local'
    })
    board.store.createWorkspace(
      {
        id: 'development',
        name: '开发',
        branchName: 'codex/dev',
        workspacePath: path.join(mobile, 'unused'),
        androidSimulator: null,
        iosSimulator: null
      },
      [
        {
          repositoryId: 'mobile',
          baseBranch: 'main',
          branchName: 'work/settings',
          worktreePath: path.join(mobile, 'unused/mobile')
        }
      ],
      []
    )
    const work = board.workItems.createItem({
      title: '设置',
      groupName: '215'
    })
    board.workItems.store.bindCreatedWorkspace(work.id, 'development', { ifVersion: work.version })
    const url = 'https://github.com/demo/mobile/pull/15'
    board.workItems.setDelivery(work.id, { prUrls: [url] })
    for (const [groupName, status] of [
      ['2.1.6', 'in_progress'],
      ['215', 'canceled']
    ]) {
      const ignored = board.workItems.createItem({ title: '忽略', groupName, status })
      board.workItems.setDelivery(ignored.id, {
        prUrls: ['https://github.com/demo/mobile/pull/22']
      })
    }
    const first = await audit('2.1.5')
    const ctx = board.environments.getContext(first.workId)
    expect(ctx.item).toMatchObject({
      title: '2.1.5 版本 Fact 核对',
      groupName: '2.1.5',
      status: 'in_progress',
      workflowPreset: 'quick_fix'
    })
    expect(ctx.workspace?.repositories).toEqual([])
    expect(ctx.workspace?.workspacePath).not.toBe(mobile)
    expect(commands[0]).toContain(
      `--repo '${mobile}' --mode release --version 2.1.5 --fetch --work-branch work/settings --work-pr ${url}`
    )
    expect(commands[0]).not.toContain('pull/22')
    board.workItems.updateItem(first.workId, { status: 'done', ifVersion: ctx.item.version })
    expect(await audit('215')).toMatchObject(first)
    expect(board.workItems.getItem(first.workId).item.status).toBe('in_progress')
    const other = await audit('220')
    expect(other.workId).not.toBe(first.workId)
    expect(other.session.sessionId).not.toBe(first.session.sessionId)
    expect(launches()).toBe(2)
    expect(await readdir(mobile)).toEqual([])
  } finally {
    board.store.close()
  }
})
