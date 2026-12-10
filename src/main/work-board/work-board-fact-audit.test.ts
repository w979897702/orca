import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { coordinatorBoard, tempRoot } from './work-board-service.fixture'

it.each([
  ['runFactAudit', '版本 Fact 核对'],
  ['runPreReviewRegression', '版本提审前回归']
] as const)('%s 按版本复用空工作区与主控，汇聚分支和 PR', async (operation, title) => {
  const { board, launch, launches } = await coordinatorBoard()
  const mobile = await tempRoot('mobile repo ')
  const commands: string[] = []
  const dispatch = async (id: string, instruction: string) => {
    commands.push(instruction)
    return (await board.openCoordinator(id, undefined, launch)).session
  }
  const audit = (version: string) => board[operation]({ version }, {}, dispatch)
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
      description: '切换主题时刷新配色',
      groupName: '215'
    })
    board.workItems.store.bindCreatedWorkspace(work.id, 'development', { ifVersion: work.version })
    const url = 'https://github.com/demo/mobile/pull/15'
    board.workItems.setDelivery(work.id, {
      prUrls: [url, 'https://github.com/demo/platform/pull/42'],
      reviewSummary: '已核对主题切换'
    })
    for (const [groupName, status] of [
      ['2.1.6', 'in_progress'],
      ['215', 'canceled']
    ]) {
      const ignored = board.workItems.createItem({ title: '忽略', groupName, status })
      board.workItems.setDelivery(ignored.id, {
        prUrls: ['https://github.com/demo/mobile/pull/22']
      })
    }
    for (const suffix of ['版本上线数据复盘', '版本提审前回归']) {
      board.workItems.createItem({
        title: `215 ${suffix}`,
        groupName: '215',
        description: '仅用于观察'
      })
    }
    const first = await audit('2.1.5')
    const ctx = board.environments.getContext(first.workId)
    expect(ctx.item).toMatchObject({
      title: `2.1.5 ${title}`,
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
    if (operation === 'runPreReviewRegression') {
      expect(commands[0]).not.toContain('--work-pr https://github.com/demo/platform/pull/42')
      expect(commands[0]).toContain('https://github.com/demo/platform/pull/42')
      for (const text of [
        'release-pre-review-regression',
        'P0/P1/P2',
        '切换主题时刷新配色',
        '已核对主题切换',
        '由 AI 在 Android 和 iOS 上实际执行',
        '截图或录屏留证',
        '需人工介入的条目单独列出',
        '双端均只能使用 Release 包',
        '严禁使用 Debug 包替代',
        'orca work simulator acquire 领取在线黑鲨真机'
      ]) {
        expect(commands[0]).toContain(text)
      }
      expect(commands[0]).not.toContain('仅用于观察')
    }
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
