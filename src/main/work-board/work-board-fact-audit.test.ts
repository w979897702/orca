import { mkdir, readdir, symlink } from 'node:fs/promises'
import path from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { RpcContext } from '../runtime/rpc/core'
import type { StructuredAgentSessionSendMutation } from '#shared/agent-session/requests/structured-agent-session-send-mutation'
import { callWorkBoardWorker, launchWithWorkBoardWorker } from './work-board-worker-client'
import {
  handoffWork,
  runWorkStage
} from '../runtime/rpc/methods/work-board/work-coordinator-handoff'
import { releaseStages } from '#shared/work-items/release-workflow'
import { hasWorkFactAudit } from '#shared/work-items/workflow-stages'
import { coordinatorBoard, tempRoot } from './work-board-service.fixture'

it.each(['runFactAudit', 'runPreReviewRegression'] as const)(
  '%s 按版本复用空工作区与主控，汇聚分支和 PR',
  async (operation) => {
    const { board, launch, launches } = await coordinatorBoard()
    const mobile = await tempRoot('mobile repo ')
    const commands: string[] = []
    const dispatch = async (id: string, instruction: string) => {
      commands.push(instruction)
      return (await board.openCoordinator(id, undefined, launch)).session
    }
    const audit = (version: string) => board[operation]({ version }, {}, dispatch)
    try {
      await audit('2.1.5')
      expect(commands.shift()).toContain('未登记可用的本地 mobile 源仓')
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
      board.workItems.store.bindCreatedWorkspace(work.id, 'development', {
        ifVersion: work.version
      })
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
        title: '2.1.5 版本总控',
        groupName: '2.1.5',
        status: 'in_progress',
        workflowPreset: 'release'
      })
      const stage = operation === 'runFactAudit' ? 'fact_audit' : 'pre_review_regression'
      expect(ctx.item.workflowStages[stage]).toMatchObject({ status: 'in_progress', runCount: 2 })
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
  }
)

it('启动 FACT 时原子校验两项开发，拒绝时不落状态且不影响手动跳过', async () => {
  const { board, item } = await coordinatorBoard()
  const work = board.workItems
  const stage = 'fact_audit'
  const start = () =>
    board.environments.startStage(item.id, {
      stage,
      status: 'in_progress',
      incrementRunCount: true
    })
  try {
    await expect(start()).rejects.toThrow('功能开发、埋点开发')
    expect(work.getItem(item.id).item.version).toBe(item.version)
    expect(work.setStage(item.id, { stage, status: 'skipped' }).workflowStages[stage].status).toBe(
      'skipped'
    )
    work.setStage(item.id, { stage: 'implement', status: 'done' })
    await expect(start()).rejects.toThrow('需先完成埋点开发')
    expect(work.getItem(item.id).item.workflowStages[stage].status).toBe('skipped')
    work.setStage(item.id, { stage: 'tracking_implement', status: 'done' })
    const audit = await start()
    expect(audit.workflowStages[stage]).toMatchObject({ status: 'in_progress', runCount: 1 })
    expect(audit.stageInstruction).toContain('stage set WORK-1 fact_audit done')
    const pilot = work.setAutoPilot(item.id, { untilStage: stage })
    const server = work.updateItem(item.id, { ifVersion: pilot.version, deliveryScope: 'server' })
    expect(server.autoPilotUntil).toBeNull()
    expect(() => work.setAutoPilot(item.id, { untilStage: stage })).toThrow('截止阶段')
    await expect(start()).rejects.toThrow('不适用')
    const release = work.updateItem(item.id, {
      ifVersion: server.version,
      workflowPreset: 'release',
      groupName: '2.3.0'
    })
    expect(release.workflowStages[stage]).toBeUndefined()
    for (const releaseStage of releaseStages) {
      await expect(
        board.environments.startStage(item.id, {
          stage: releaseStage,
          status: 'in_progress',
          incrementRunCount: true
        })
      ).rejects.toThrow('桌面或手机的版本专用入口')
    }
    expect(work.getItem(item.id).item.workflowStages).toEqual(release.workflowStages)
    const restored = work.updateItem(item.id, {
      ifVersion: release.version,
      workflowPreset: 'standard',
      deliveryScope: 'client'
    })
    expect(restored.workflowStages[stage]).toEqual(audit.workflowStages[stage])
  } finally {
    board.store.close()
  }
})

it('直达交付保留新单 FACT 待办，切回客户端或按需领取 mobile 后恢复核对', async () => {
  const { board, item } = await coordinatorBoard()
  const work = board.workItems
  const pilot = { untilStage: 'fact_audit' }
  try {
    const jumping = work.setStage(item.id, { stage: 'review_deliver', status: 'done' })
    expect(jumping.workflowStages.fact_audit).toEqual({ status: 'idle' })
    const server = work.createItem({ title: '接口', deliveryScope: 'server' })
    work.updateItem(server.id, { ifVersion: server.version, deliveryScope: 'fullstack' })
    expect(work.setAutoPilot(server.id, pilot).autoPilotUntil).toBe('fact_audit')
    const custom = work.createItem({ title: '端侧', deliveryScope: 'custom' })
    const { workspace } = await board.environments.prepare(custom.id, {
      ifVersion: custom.version,
      repositories: []
    })
    expect(() => work.setAutoPilot(custom.id, pilot)).toThrow('截止阶段')
    board.store.createRepository({
      id: 'mobile',
      name: 'Mobile',
      remoteUrl: 'https://github.com/demo/mobile',
      defaultBranch: 'main',
      sourcePath: await tempRoot(),
      sourceType: 'local'
    })
    board.store.addWorkspaceRepository(workspace.id, {
      repositoryId: 'mobile',
      baseBranch: 'main',
      worktreePath: path.join(workspace.workspacePath, 'mobile')
    })
    expect((await board.get(custom.id)).item.repos).toEqual(['Mobile'])
    for (const mobile of [true, false]) {
      const options = { mobile, historyLimit: 0 }
      const snapshot = await board.snapshot(options)
      expect(snapshot.items.find((i: { id: string }) => i.id === custom.id)?.repos).toEqual([
        'Mobile'
      ])
    }
    expect(work.setAutoPilot(custom.id, pilot).autoPilotUntil).toBe('fact_audit')
    expect(
      work.setStage(custom.id, { stage: 'review_deliver', status: 'in_progress' }).workflowStages
        .fact_audit
    ).toEqual({ status: 'idle' })
  } finally {
    board.store.close()
  }
})

it('直接改成进行中也要校验前置，拒绝后不留进度或改变可见性', async () => {
  const { board } = await coordinatorBoard()
  const work = board.workItems
  const stage = 'fact_audit'
  try {
    for (const deliveryScope of ['client', 'server', 'custom'] as const) {
      const item = work.createItem({ title: deliveryScope, deliveryScope })
      const start = () => work.setStage(item.id, { stage, status: 'in_progress' })
      expect(start).toThrow(deliveryScope === 'client' ? '功能开发、埋点开发' : '不适用')
      const current = work.getItem(item.id).item
      expect(current.version).toBe(item.version)
      expect(current.workflowStages).toEqual(item.workflowStages)
      expect(hasWorkFactAudit(current)).toBe(deliveryScope === 'client')
      for (const status of ['skipped', 'done', 'idle'] as const) {
        expect(work.setStage(item.id, { stage, status }).workflowStages[stage].status).toBe(status)
      }
    }
  } finally {
    board.store.close()
  }
})

it('前置重置后拒绝重新计次，发送失败仍能按版本回滚到进行中', async () => {
  const { board, item } = await coordinatorBoard()
  const work = board.workItems
  const input = { stage: 'fact_audit', status: 'in_progress' }
  try {
    work.setStage(item.id, { stage: 'implement', status: 'done' })
    expect(() => work.setStage(item.id, input)).toThrow('需先完成埋点开发')
    work.setStage(item.id, { stage: 'tracking_implement', status: 'done' })
    const started = work.setStage(item.id, { ...input, incrementRunCount: true })
    const ifStageUpdatedAt = started.workflowStages.fact_audit.updatedAt
    work.setStage(item.id, { stage: 'implement', status: 'idle' })
    expect(() => work.setStage(item.id, { ...input, incrementRunCount: true })).toThrow('功能开发')
    const rollback = () => work.setStage(item.id, { ...input, ifStageUpdatedAt })
    expect(rollback().workflowStages.fact_audit).toMatchObject({
      status: 'in_progress',
      runCount: 1
    })
    expect(rollback).toThrow('阶段状态已变化')
  } finally {
    board.store.close()
  }
})

const { launchChat, sendChat } = vi.hoisted(() => ({
  launchChat: vi.fn(),
  sendChat: vi.fn()
}))
vi.mock('./work-board-worker-client', () => ({
  callWorkBoardWorker: vi.fn(),
  launchWithWorkBoardWorker: vi.fn()
}))
vi.mock('../persistence/loading-store/user-data-path', () => ({
  getCanonicalUserDataPath: () => ''
}))
vi.mock('../runtime/rpc/methods/preflight/installed-agents', () => ({
  listInstalledWorkspaceAgents: () => ({ agents: ['antigravity'] })
}))
vi.mock('../runtime/rpc/methods/agent-launch/agent-launch', () => ({
  launchAgentOnHost: launchChat
}))
vi.mock(
  '../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-gate',
  () => ({
    requireInstalledStructuredHost: () => ({})
  })
)
vi.mock(
  '../runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-send-compatibility',
  () => ({
    sendStructuredAgentSessionForClient: sendChat
  })
)

async function handoffBoard() {
  const { board, item, rows, launch, launches } = await coordinatorBoard()
  onTestFinished(() => board.store.close())
  vi.mocked(callWorkBoardWorker).mockImplementation(
    async (_host, _root, operation, [id, input, actor]) => {
      switch (operation) {
        case 'get':
          return board.get(id)
        case 'update':
          return board.mutate('update', id, input, actor)
        case 'environments.startStage':
          return board.environments.startStage(id, input)
        case 'workItems.setStage':
          return board.workItems.setStage(id, input)
        default:
          throw new Error(operation)
      }
    }
  )
  vi.mocked(launchWithWorkBoardWorker).mockImplementation((_host, _root, id, selected, start) =>
    board.openCoordinator(id, selected, start)
  )
  const conversations = new Map<
    string,
    { location: { workspaceId: string }; currentFence: number }
  >()
  launchChat.mockImplementation(async ({ target, presentation, surface }) => {
    expect({ presentation, surface }).toEqual({ presentation: 'background', surface: 'chat' })
    const result = await launch(target.worktree)
    conversations.set(result.outcome.sessionId, {
      location: { workspaceId: result.worktreeId },
      currentFence: 7
    })
    return result
  })
  const messages: StructuredAgentSessionSendMutation[] = []
  sendChat.mockImplementation((mutation: StructuredAgentSessionSendMutation) => {
    messages.push(mutation)
    return { ok: true }
  })
  const context = (sessionId?: string, workspaceId = 'code') => {
    const ctx = {
      caller: { kind: 'local-cli' },
      runtime: {
        openAgentSessionRecordStore: () => ({
          getConversation: (id: string) => conversations.get(id)
        })
      },
      orchestrationCaller: sessionId && { sessionId, orcaSessionId: sessionId, workspaceId }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: 仅替代运行时会话记录，工作项和绑定使用真实临时库。
    return ctx as unknown as RpcContext
  }
  return { board, item, rows, launches, context, messages }
}

it('交接从编号和 UUID 复用一个后台主控，简报和阶段指令只发到该会话', async () => {
  const { board, item, rows, launches, context, messages } = await handoffBoard()
  const caller = context('from-code')
  const [first, second] = await Promise.all([
    handoffWork({ id: item.identifier }, caller),
    handoffWork({ id: item.id }, caller)
  ])
  expect(launches()).toBe(1)
  expect(first).toMatchObject({
    delivered: false,
    item: { status: 'in_progress' },
    sessionId: 'launched-1'
  })
  expect(second.sessionId).toBe(first.sessionId)
  expect(messages).toEqual([])
  expect(
    board.store.db
      .prepare('SELECT session_key FROM work_item_orca_coordinators WHERE work_item_id=?')
      .get(item.id)
  ).toMatchObject({ session_key: 'orca:chat:launched-1' })
  expect(board.environments.getContext(item.id).workspace).toMatchObject({
    id: first.workspaceId,
    workspacePath: first.workspacePath
  })
  expect([...rows.values()]).toMatchObject([
    { path: first.workspacePath, coordinatorKey: 'orca:chat:launched-1' }
  ])
  const brief = await handoffWork({ id: item.id, prompt: '先核对范围' }, caller)
  expect(brief).toMatchObject({ delivered: true, item: { workflowStages: {} } })
  expect(messages[0]).toMatchObject({
    envelope: { sessionId: 'launched-1', expectedRuntimeFence: 7 },
    delivery: 'queue-if-active',
    body: { blocks: [{ text: expect.stringMatching(/WORK-1.*from-code.*先核对范围/s) }] }
  })
  const result = await handoffWork(
    { id: item.identifier, prompt: '保留旧接口', stage: 'implement' },
    caller
  )
  expect(result).toMatchObject({
    delivered: true,
    stage: 'implement',
    item: { workflowStages: { implement: { status: 'in_progress', runCount: 1 } } }
  })
  expect(messages[1]).toMatchObject({
    envelope: { sessionId: 'launched-1' },
    body: {
      blocks: [
        {
          text: expect.stringMatching(
            /外部会话交接上下文.*保留旧接口.*stage set WORK-1 implement done/s
          )
        }
      ]
    }
  })
  const self = context(first.sessionId)
  await expect(handoffWork({ id: item.id, prompt: '重发' }, self)).rejects.toThrow('无需自我交接')
  await expect(handoffWork({ id: item.id, stage: 'implement' }, self)).rejects.toThrow(
    '无需自我交接'
  )
  expect((await handoffWork({ id: item.id }, self)).delivered).toBe(false)
  expect(messages).toHaveLength(2)
  expect(board.workItems.getItem(item.id).item.workflowStages.implement.runCount).toBe(1)
})

it('交接预检拦下缺前置、不可见和版本阶段，不建环境、不改状态', async () => {
  const { board, item, context, launches, messages } = await handoffBoard()
  const server = board.workItems.createItem({ title: '后端', deliveryScope: 'server' })
  const release = board.workItems.createItem({
    title: '版本',
    groupName: '2.2.0',
    workflowPreset: 'release'
  })
  for (const [work, reason] of [
    [item, '功能开发、埋点开发'],
    [server, '不适用'],
    [release, '版本专用入口']
  ] as const) {
    await expect(
      handoffWork({ id: work.id, stage: 'fact_audit', prompt: '核对' }, context())
    ).rejects.toThrow(reason)
    expect(board.environments.getContext(work.id)).toMatchObject({
      item: { version: work.version, status: 'todo', workflowStages: {} },
      workspace: null
    })
  }
  expect(launches()).toBe(0)
  expect(messages).toEqual([])
})

it('阶段启动按已验证会话或本机真实目录判断，建单来源和切换目录不能冒用目标身份', async () => {
  const { board, context, rows } = await handoffBoard()
  const item = board.workItems.createItem(
    { title: '新需求' },
    { actorType: 'agent', threadId: 'from-code' }
  )
  const start = (c: RpcContext, cwd?: string) =>
    runWorkStage(
      {
        id: item.identifier,
        stage: 'implement',
        status: 'in_progress',
        incrementRunCount: true,
        cwd
      },
      c
    )
  const outside = await tempRoot()
  const hint = 'orca work handoff WORK-2 --stage implement --prompt'
  await expect(start(context(), outside)).rejects.toThrow(hint)
  await expect(start(context('from-code'), outside)).rejects.toThrow(hint)
  const { workspacePath, sessionId } = await handoffWork({ id: item.id }, context())
  const [worktreeId] = rows.keys()
  await expect(start(context('from-code'), workspacePath)).rejects.toThrow(hint)
  await expect(start(context('other-work'), outside)).rejects.toThrow(hint)
  const sibling = `${workspacePath}-other`
  await mkdir(sibling)
  await expect(start(context(), sibling)).rejects.toThrow(hint)
  const link = path.join(workspacePath, 'external')
  await symlink(outside, link, 'junction')
  await expect(start(context(), link)).rejects.toThrow(hint)
  expect(board.workItems.getItem(item.id).item.workflowStages).toEqual({})
  const subdir = path.join(workspacePath, 'repo')
  await mkdir(subdir)
  await start(context(sessionId), outside)
  await start(context('same-work', worktreeId), outside)
  await start(context(), subdir)
  expect(board.workItems.getItem(item.id).item.workflowStages.implement).toMatchObject({
    status: 'in_progress',
    runCount: 3
  })
})

it('阶段交接只在明确拒收时撤回状态，回执未知时保留执行现场', async () => {
  const { board, item, context } = await handoffBoard()
  const work = board.workItems
  work.updateItem(item.id, { status: 'in_review', ifVersion: item.version })
  const request = () => handoffWork({ id: item.id, stage: 'implement' }, context())
  sendChat.mockResolvedValueOnce({
    ok: false,
    refusal: { code: 'agent_session_owner_restart_failed', message: '无法启动' }
  })
  await expect(request()).rejects.toThrow('无法启动')
  expect(work.getItem(item.id).item).toMatchObject({
    status: 'in_progress',
    workflowStages: { implement: { status: 'idle' } }
  })
  sendChat.mockResolvedValueOnce({
    ok: false,
    refusal: { code: 'agent_session_operation_unknown', message: '连接中断' }
  })
  await expect(request()).rejects.toThrow('投递结果未知')
  expect(work.getItem(item.id).item.workflowStages.implement.status).toBe('in_progress')
})
