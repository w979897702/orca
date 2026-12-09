import { mkdir, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { expect, it, onTestFinished } from 'vitest'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { RuntimeWorktreePsSummary } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { parseQuickIntakeInput } from '../../shared/work-items/quick-intake'
import { workflowStageIds, workflowStageInstruction } from '../../shared/work-items/workflow-stages'
import { openWorkBoard } from './work-board-service.mjs'
import { syncWorkspaceWorkItemAgents } from './workspace-agents.mjs'
import { releaseWorks, releaseCalendar } from './release-readiness.fixture'
import { boardVersions, releaseProgressSummary } from '../../shared/work-items/release-readiness'

async function tempRoot(prefix = 'orca-board-') {
  const root = await mkdtemp(path.join(os.tmpdir(), prefix))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

function boardOptions(root: string, configPaths: string[] = []) {
  return { legacyPath: path.join(root, 'absent.db'), configPaths }
}

it('保留旧库和 WAL 中已提交的数据，重开沿用 Orca 新库', async () => {
  const root = await tempRoot()
  const legacyPath = path.join(root, 'legacy.db')
  const source = new DatabaseSync(legacyPath)
  source.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES ('已提交')"
  )
  const before = await Promise.all([readFile(legacyPath), readFile(`${legacyPath}-wal`)])
  try {
    const board = await openWorkBoard(root, {}, { legacyPath, configPaths: [] })
    try {
      expect(board.store.db.prepare('SELECT value FROM marker').get().value).toBe('已提交')
      board.store.db.exec("UPDATE marker SET value='新库'")
    } finally {
      board.store.close()
    }
    expect(await Promise.all([readFile(legacyPath), readFile(`${legacyPath}-wal`)])).toEqual(before)
    const reopened = await openWorkBoard(root, {}, { legacyPath, configPaths: [] })
    try {
      expect(reopened.store.db.prepare('SELECT value FROM marker').get().value).toBe('新库')
    } finally {
      reopened.store.close()
    }
  } finally {
    source.close()
  }
})

type WorkspaceRow = Pick<
  RuntimeWorktreePsSummary,
  'worktreeId' | 'path' | 'hostId' | 'coordinatorKey' | 'sidebarStatus'
> & {
  displayName?: string
  agents?: Partial<RuntimeWorktreePsSummary['agents'][number]>[]
}

type SessionRecord = Pick<AgentSessionRecord, 'provider' | 'conversationName'> & {
  location: Pick<AgentSessionRecord['location'], 'executionHostId' | 'workspaceId'>
}

it('旧库升级保留工作项及版本，并补齐标准需求与按需复核', async () => {
  const root = await tempRoot()
  const options = boardOptions(root)
  const board = await openWorkBoard(root, {}, options)
  try {
    board.workItems.createItem({ title: '升级前的需求' })
    board.store.db.exec(
      'ALTER TABLE work_items DROP COLUMN workflow_preset; ALTER TABLE work_items DROP COLUMN cross_review_mode; ALTER TABLE work_items DROP COLUMN workflow_stages_json;'
    )
  } finally {
    board.store.close()
  }
  const upgraded = await openWorkBoard(root, {}, options)
  try {
    expect(upgraded.workItems.getItem('WORK-1').item).toMatchObject({
      title: '升级前的需求',
      workflowStages: {},
      version: 1,
      workflowPreset: 'standard',
      crossReviewMode: 'auto'
    })
  } finally {
    upgraded.store.close()
  }
})

async function coordinatorBoard(roleRouting?: Record<string, object>) {
  const root = await tempRoot()
  const config = path.join(root, 'config.json')
  await writeFile(config, JSON.stringify({ workspaceRoot: path.join(root, 'workspaces') }))
  if (roleRouting) {
    await mkdir(path.join(root, 'work-board'))
    await writeFile(path.join(root, 'work-board', 'config.json'), JSON.stringify({ roleRouting }))
  }
  const repoId = randomUUID()
  const rows = new Map<string, WorkspaceRow>()
  const records = new Map<string, SessionRecord>()
  const host = {
    getWorktreePs: async () => ({ worktrees: Array.from(rows.values(), (row) => ({ ...row })) }),
    listVisibleRepos: () => [],
    updateProjectHostSetup: async () => {},
    showManagedWorktree: async (selector: string) => rows.get(selector.slice(3))!,
    updateManagedWorktreeMeta: async (
      selector: string,
      patch: Partial<WorkspaceRow>,
      _writer: unknown,
      condition?: { initializeCoordinatorOnly?: true; ifCoordinatorKey?: null }
    ) => {
      const row = rows.get(selector.slice(3))!
      if (
        !condition ||
        row.coordinatorKey ===
          (condition.initializeCoordinatorOnly ? undefined : condition.ifCoordinatorKey)
      ) {
        Object.assign(row, patch)
      }
      return { ...row }
    },
    addRepo: async (directory: string) => {
      const worktreeId = `${repoId}::${directory}`
      rows.set(worktreeId, { worktreeId, path: directory, hostId: 'local' })
      return { id: repoId, path: directory, kind: 'folder' }
    },
    openAgentSessionRecordStore: () => ({ getRecord: (id: string) => records.get(id) })
  }
  const board = await openWorkBoard(root, host, boardOptions(root, [config]))
  const item = board.workItems.createItem({ title: '迁移验收' })
  let launches = 0
  const launch = async (selector: string) => ({
    worktreeId: selector.slice(3),
    outcome: { kind: 'structured', sessionId: `launched-${++launches}` }
  })
  return { board, item, rows, records, launch, launches: () => launches }
}

it('Web 和后端只生成设备指针，移动仓库或设备绑定保留领还与双端规则', async () => {
  const root = await tempRoot('orca-agents-')
  const item = {
    identifier: 'WORK-1',
    title: '发布验收',
    workflowPreset: 'standard',
    crossReviewMode: 'auto'
  }
  async function rules(name: string, iosSimulator?: string, sourcePath?: string) {
    const workspace = {
      id: 'demo',
      name: 'demo',
      workspacePath: root,
      branchName: 'demo',
      resources: [],
      iosSimulator,
      repositories: [
        {
          name,
          sourcePath,
          worktreePath: path.join(root, name),
          baseBranch: 'main',
          status: 'ready'
        }
      ]
    }
    expect(syncWorkspaceWorkItemAgents(workspace, item).synced).toBe(true)
    return readFile(path.join(root, 'AGENTS.md'), 'utf8')
  }
  for (const name of ['mobile-web', 'backend']) {
    const web = await rules(name)
    expect(web).toContain('涉及移动端设备时，按 manage-work-items Skill 领取和归还模拟器。')
    expect(web).not.toMatch(/UDID|黑鲨|代码改动或验收任务在 push|同时修改双端|simulator reclaim/)
    // 同等单仓标准 Work 在裁剪前约 4250 字符。
    expect([...web].length).toBeLessThan(3000)
  }
  for (const mobile of [
    await rules('mobile-android-ui'),
    await rules('backend', 'sim-id'),
    await rules('client', undefined, '/repos/ios/app')
  ]) {
    expect(mobile).toContain('同时修改双端')
    expect(mobile).toContain('iOS UDID')
    expect(mobile).toContain('push 成功后归还')
    expect(mobile).not.toContain('--owner-stopped')
  }
  expect(await rules('mobile-web')).not.toContain('iOS UDID')
})

it('任务中心 config.json 的角色覆盖同时用于派工表和新建主控，未覆盖的角色沿用默认值', async () => {
  const coordinator = { agent: 'codex', model: 'gpt-6.2-sol', effort: 'high' }
  const { board, item, launch } = await coordinatorBoard({
    coordinator,
    code_review: { model: 'gemini-pro' }
  })
  try {
    await board.openCoordinator(item.id, undefined, (selector: string, route: unknown) => {
      expect(route).toEqual(coordinator)
      return launch(selector)
    })
    const { workspace } = board.environments.getContext(item.id)
    const rules = await readFile(path.join(workspace.workspacePath, 'AGENTS.md'), 'utf8')
    expect(rules).toContain('（coordinator） | `--agent codex --model gpt-6.2-sol --effort high`')
    expect(rules).toContain('（code_review） | `--agent antigravity --model gemini-pro`')
    expect(rules).toContain('（tracking_verify） | `--agent codex`')
    const skill = path.join(workspace.workspacePath, '.agents', 'skills', 'media-prep')
    await mkdir(skill, { recursive: true })
    await writeFile(path.join(skill, 'SKILL.md'), '# media-prep')
    const refreshed = await board.get(item.id)
    const instruction = (stage: Parameters<typeof workflowStageInstruction>[1]) =>
      workflowStageInstruction(refreshed.item, stage, refreshed.workspace)
    expect(instruction('ui_acceptance')).toContain('media-prep')
    expect(instruction('prd_design_review')).toContain('media-prep')
    expect(instruction('tracking_verify')).not.toContain('media-prep')
  } finally {
    board.store.close()
  }
})

it('版本摘要合并别名，按实际状态互斥分组并带上全部 PR、风险与日程倒计时', () => {
  const versions = boardVersions(releaseWorks, releaseCalendar)
  expect(versions.map((row) => row.version)).toEqual(['216', '215'])
  const row = versions[1]
  expect(row).toMatchObject({
    total: 3,
    done: 1,
    decisions: 1,
    reviewed: 1,
    withPr: 1,
    withRisks: 1
  })
  expect(releaseProgressSummary(row, '2026-12-09')).toBe(`## 2.1.5 发版进度

- 提测：2026-12-07（已过 2 天）
- 封板：2026-12-09（今天）
- 发版：2026-12-11（还有 2 天）

**整体完成率** 33%（1/3） · 已过复核 1 项 · 有 PR 1 项 · 有未解决风险 1 项

### 已完成（1）
- WORK-1 说明
  - PR：<https://example.org/pr/1>
  - PR：<https://example.org/pr/2>

### 进行中（1）
- WORK-3 筛选

### 待拍板（1）
- WORK-2 支付
  - 未解决风险：回归待确认
  - 未解决风险：依赖升级`)
})

it('阶段更新保留其他阶段、累计运行次数，并拒绝非法或过期的变更', async () => {
  const { board, item } = await coordinatorBoard()
  try {
    const set = (stage: string, status: string, incrementRunCount = false) =>
      board.workItems.setStage(item.identifier, { stage, status, incrementRunCount })
    const first = set('tracking_review', 'in_progress', true)
    set('prd_design_review', 'skipped')
    set('tracking_review', 'done')
    const rerun = set('tracking_review', 'in_progress', true)
    expect(rerun.workflowStages).toMatchObject({
      prd_design_review: { status: 'skipped', runCount: 0 },
      tracking_review: { status: 'in_progress', runCount: 2 }
    })
    expect(() =>
      board.workItems.setStage(item.id, {
        stage: 'tracking_review',
        status: 'idle',
        ifStageUpdatedAt: first.workflowStages.tracking_review.updatedAt
      })
    ).toThrow('阶段状态已变化')
    expect(() => set('verify', 'done')).toThrow('无效')
    expect(() => set('implement', 'invalid')).toThrow('无效')
    expect((await board.get(item.id)).item.version).toBe(rerun.version)
    expect((await board.list()).items[0].workflowStages).toEqual(rerun.workflowStages)
    const quick = board.workItems.createItem({ title: '小改', workflowPreset: 'quick_fix' })
    expect(() =>
      board.workItems.setStage(quick.id, { stage: 'tracking_review', status: 'done' })
    ).toThrow('无效')
    expect(
      board.workItems.setStage(quick.id, { stage: 'verify', status: 'done' }).workflowStages.verify
        .status
    ).toBe('done')
    board.workItems.updateItem(item.id, { ifVersion: rerun.version, status: 'done' })
    expect(() => set('implement', 'in_progress', true)).toThrow('只能查看')
  } finally {
    board.store.close()
  }
})

it('两种预设按约定顺序生成带资料、仓库、技能和阶段回写命令的指令', () => {
  expect(workflowStageIds.standard).toEqual([
    'prd_design_review',
    'tracking_review',
    'tech_design',
    'implement',
    'ui_acceptance',
    'tracking_verify',
    'review_deliver'
  ])
  expect(workflowStageIds.quick_fix).toEqual(['implement', 'verify', 'review_deliver'])
  const item = {
    identifier: 'WORK-21',
    title: '通知入口',
    description: '确认曝光时机',
    crossReviewMode: 'required',
    workflowPreset: 'standard'
  } as const
  const instruction = workflowStageInstruction(item, 'tracking_review', {
    repositories: [{ name: 'mobile' }],
    resources: [{ name: '埋点表', url: 'https://example.org/tracking' }]
  })
  for (const expected of [
    'WORK-21',
    '通知入口',
    '确认曝光时机',
    '埋点评审',
    'mobile',
    'https://example.org/tracking',
    '必须独立交叉复核',
    'orbit-tracking',
    '`orca work stage set WORK-21 tracking_review done`'
  ]) {
    expect(instruction).toContain(expected)
  }
  const quick = workflowStageInstruction(
    { ...item, workflowPreset: 'quick_fix', crossReviewMode: 'off' },
    'review_deliver'
  )
  expect(quick).toContain('「交付」阶段')
  expect(quick).toContain('豁免独立交叉复核')
})

it('日常小改默认豁免复核，修改任一属性只重写专属工作区对应规则', async () => {
  const { board } = await coordinatorBoard()
  try {
    const work = board.workItems
    expect(
      work.createItem({
        title: '手工覆盖',
        workflowPreset: 'quick_fix',
        crossReviewMode: 'required'
      }).crossReviewMode
    ).toBe('required')
    const item = work.createItem({ title: '调整标题', workflowPreset: 'quick_fix' })
    expect(item.crossReviewMode).toBe('off')
    const bound = await board.environments.prepare(item.id, {
      ifVersion: item.version,
      repositories: []
    })
    const file = path.join(bound.workspace.workspacePath, 'AGENTS.md')
    const initial = await readFile(file, 'utf8')
    expect(initial).toContain('日常小改直跑模式')
    expect(initial).toContain('豁免独立交叉复核')
    expect(initial).not.toContain('代码复核｜任务名')
    await writeFile(file, `${initial}\n用户补充的验收要求\n`)

    const required = work.updateItem(item.id, {
      ifVersion: bound.item.version,
      crossReviewMode: 'required'
    })
    const requiredRules = await readFile(file, 'utf8')
    expect(requiredRules).toContain('日常小改直跑模式')
    expect(requiredRules).toContain('无论改动行数')
    expect(requiredRules).toContain('代码复核｜任务名')
    expect(requiredRules).not.toContain('豁免独立交叉复核')

    const standard = work.updateItem(item.id, {
      ifVersion: required.version,
      workflowPreset: 'standard'
    })
    const standardRules = await readFile(file, 'utf8')
    expect(standardRules).toContain('标准需求（standard）')
    expect(standardRules).toContain('无论改动行数')
    expect(standardRules).not.toContain('日常小改直跑模式')

    work.updateItem(item.id, { ifVersion: standard.version, crossReviewMode: 'auto' })
    const autoRules = await readFile(file, 'utf8')
    expect(autoRules).toContain('达到 500 行')
    expect(autoRules).toContain('数据库变更')
    expect(autoRules).toContain('用户补充的验收要求')
    expect((await board.get(item.id)).item).toMatchObject({
      workflowPreset: 'standard',
      crossReviewMode: 'auto'
    })
  } finally {
    board.store.close()
  }
})

it('工作项支持修改、删除和撤销，并发打开主控只准备一个空 Workspace 和一条会话', async () => {
  const { board, item, rows, launch, launches } = await coordinatorBoard()
  try {
    const changed = board.workItems.updateItem(item.id, {
      title: '主控验收',
      ifVersion: item.version
    })
    board.deleteItem(item.id, { ifVersion: changed.version })
    expect((await board.list()).items).toHaveLength(0)
    board.undoDelete(item.id)
    const [first, second] = await Promise.all([
      board.openCoordinator(item.id, undefined, launch),
      board.openCoordinator(item.identifier, undefined, launch)
    ])
    expect(launches()).toBe(1)
    expect(second.key).toBe(first.key)
    const { item: bound, workspace } = board.environments.getContext(item.id)
    expect(bound.status).toBe('in_progress')
    expect(bound.workspaceBinding).toBe('exclusive')
    expect(bound.orcaCoordinator).toBe(first.key)
    expect(rows.get(first.session.worktreeId)?.coordinatorKey).toBe(first.key)
    expect(bound.orcaSessions).toHaveLength(1)
    expect(workspace.repositories).toEqual([])
    expect(await readFile(path.join(workspace.workspacePath, 'AGENTS.md'), 'utf8')).toContain(
      '主控验收'
    )
  } finally {
    board.store.close()
  }
})

it('搁置的 Work 在专属工作区恢复执行后进入待确认，仅查看时保留搁置', async () => {
  const { board, item, rows, launch } = await coordinatorBoard()
  try {
    const { session } = await board.openCoordinator(item.id, undefined, launch)
    const row = rows.get(session.worktreeId)!
    const read = () => board.workItems.getItem(item.id).item
    const pending = board.workItems.updateItem(item.id, {
      status: 'pending',
      ifVersion: read().version
    })
    for (const [sidebar, status, displayStatus] of [
      ['inactive', 'pending', 'pending'],
      ['working', 'in_progress', 'in_progress'],
      ['done', 'in_progress', 'in_review'],
      ['inactive', 'in_progress', 'in_review']
    ] as const) {
      row.sidebarStatus = sidebar
      const listed = (await board.list()).items[0]
      const version = status === 'pending' ? pending.version : pending.version + 1
      expect(read()).toMatchObject({ status, version, updatedAt: listed.updatedAt })
      const expected = { status, version, display: { status: displayStatus } }
      expect(listed).toMatchObject(expected)
      expect((await board.get(item.id)).item).toMatchObject(expected)
    }
  } finally {
    board.store.close()
  }
})

it('迁移旧主控，工作区改绑后看板、详情和租约回收立即认新主控', async () => {
  const { board, item, rows, launch, launches } = await coordinatorBoard()
  try {
    const first = await board.openCoordinator(item.id, undefined, launch)
    const row = rows.get(first.session.worktreeId)!
    delete row.coordinatorKey
    expect((await board.list()).items[0].orcaCoordinator).toBe(first.key)
    expect(row.coordinatorKey).toBe(first.key)
    const session = {
      kind: 'terminal',
      sessionId: 'tab-new',
      worktreeId: row.worktreeId,
      title: '接手排查'
    }
    row.coordinatorKey = 'orca:terminal:tab-new'
    row.agents = [
      {
        paneKey: 'tab-new:pane',
        agentType: 'codex',
        state: 'waiting',
        orcaSessionId: 'new-owner',
        conversationName: session.title
      }
    ]
    for (const projected of [(await board.list()).items[0], (await board.get(item.id)).item]) {
      expect(projected).toMatchObject({ orcaCoordinator: 'orca:terminal:tab-new', waiting: true })
      expect(projected.orcaSessions).toContainEqual(session)
    }
    const bound = board.environments.getContext(item.id).item
    expect(bound.orcaCoordinator).toBe(first.key)
    const lease = board.store.acquireSimulator(bound, 'worker', 'ios', [
      { device: '测试设备', selector: 'device' }
    ])
    const reclaim = {
      id: item.id,
      owner: 'worker',
      platform: 'ios',
      selector: 'device',
      leaseId: lease.leaseId,
      ownerStopped: true
    }
    await expect(board.simulator('reclaim', reclaim, first.session.sessionId)).rejects.toThrow(
      '主控绑定'
    )
    await expect(
      board.simulator('reclaim', { ...reclaim, leaseId: '旧租约' }, 'new-owner')
    ).rejects.toThrow('目标租约')
    await expect(board.simulator('reclaim', reclaim, 'new-owner')).resolves.toEqual({
      status: 'released'
    })
    await expect(board.openCoordinator(item.id, first.key, launch)).rejects.toThrow(
      '主控已被其他窗口选定，请刷新看板'
    )
    expect(await board.openCoordinator(item.id, undefined, launch)).toEqual({
      key: 'orca:terminal:tab-new',
      session
    })
    expect(board.workItems.getItem(item.id).item).toMatchObject({
      orcaCoordinator: 'orca:terminal:tab-new',
      orcaSessions: expect.arrayContaining([expect.objectContaining(session)])
    })
    expect(launches()).toBe(1)
  } finally {
    board.store.close()
  }
})

it('清空主对话后保留候选会话，可选另一个主控或新建 Gemini 主控', async () => {
  const { board, item, rows, records, launch, launches } = await coordinatorBoard()
  try {
    const first = await board.openCoordinator(item.id, undefined, launch)
    const row = rows.get(first.session.worktreeId)!
    row.coordinatorKey = null
    records.set('other-chat', {
      provider: 'codex',
      location: { executionHostId: 'local', workspaceId: row.worktreeId }
    })
    await board.linkSession(item.id, {
      kind: 'chat',
      sessionId: 'other-chat',
      worktreeId: row.worktreeId,
      title: '历史会话'
    })
    for (const projected of [(await board.list()).items[0], (await board.get(item.id)).item]) {
      expect(projected).not.toHaveProperty('orcaCoordinator')
      expect(projected.waiting).toBe(false)
    }
    const bound = board.environments.getContext(item.id).item
    const lease = board.store.acquireSimulator(bound, 'worker', 'ios', [
      { device: '测试设备', selector: 'device' }
    ])
    await expect(
      board.simulator(
        'reclaim',
        {
          id: item.id,
          owner: 'worker',
          platform: 'ios',
          selector: 'device',
          leaseId: lease.leaseId,
          ownerStopped: true
        },
        first.session.sessionId
      )
    ).rejects.toThrow('主控绑定')
    expect(await board.coordinatorChoices(item.id)).toEqual([
      { key: 'orca:chat:other-chat', title: '历史会话', agent: 'codex' }
    ])
    expect((await board.openCoordinator(item.id, 'orca:chat:other-chat', launch)).key).toBe(
      'orca:chat:other-chat'
    )
    expect(row.coordinatorKey).toBe('orca:chat:other-chat')
    expect(board.workItems.getItem(item.id).item.orcaCoordinator).toBe(row.coordinatorKey)
    expect(launches()).toBe(1)
    row.coordinatorKey = null
    expect((await board.openCoordinator(item.id, undefined, launch)).key).toBe(
      'orca:chat:launched-2'
    )
    expect(row.coordinatorKey).toBe('orca:chat:launched-2')
    expect(board.workItems.getItem(item.id).item.orcaCoordinator).toBe(row.coordinatorKey)
    expect(launches()).toBe(2)
  } finally {
    board.store.close()
  }
})

it('工作区先设的主对话从历史记录取得标题，首次打开才登记到 Work', async () => {
  const { board, item, rows, records, launch, launches } = await coordinatorBoard()
  try {
    const { workspace } = await board.environments.prepare(item.id, {
      repositories: [],
      ifVersion: item.version
    })
    const worktreeId = 'folder:work-board-test'
    const key = 'orca:chat:workspace-first'
    rows.set('remote', {
      hostId: 'ssh:other',
      path: workspace.workspacePath,
      worktreeId: 'remote',
      coordinatorKey: 'orca:chat:wrong'
    })
    rows.set(worktreeId, {
      hostId: 'local',
      path: workspace.workspacePath,
      worktreeId,
      coordinatorKey: key
    })
    const session = {
      kind: 'chat',
      sessionId: 'workspace-first',
      worktreeId,
      title: '工作区主对话'
    }
    records.set(session.sessionId, {
      provider: 'codex',
      location: { executionHostId: 'local', workspaceId: worktreeId },
      conversationName: session.title
    })
    const detail = await board.get(item.id)
    for (const projected of [(await board.list()).items[0], detail.item]) {
      expect(projected).toMatchObject({ orcaCoordinator: key, orcaSessions: [session] })
    }
    expect(detail.sessionAgents).toEqual([{ key, agent: 'codex', title: session.title }])
    expect(board.workItems.getItem(item.id).item.orcaSessions).toBeUndefined()
    expect(await board.openCoordinator(item.id, key, launch)).toEqual({ key, session })
    expect(board.workItems.getItem(item.id).item).toMatchObject({
      orcaCoordinator: key,
      orcaSessions: [session]
    })
    expect(launches()).toBe(0)
  } finally {
    board.store.close()
  }
})

it('新主控启动期间工作区改绑时保留用户的选择和已启动的会话', async () => {
  const { board, item, rows, launch, launches } = await coordinatorBoard()
  try {
    const first = await board.openCoordinator(item.id, undefined, launch)
    const row = rows.get(first.session.worktreeId)!
    row.coordinatorKey = null
    await expect(
      board.openCoordinator(item.id, undefined, async (selector: string) => {
        row.coordinatorKey = 'orca:chat:concurrent'
        return launch(selector)
      })
    ).rejects.toThrow('主控已被其他窗口选定，请刷新看板')
    expect(row.coordinatorKey).toBe('orca:chat:concurrent')
    expect((await board.openCoordinator(item.id, undefined, launch)).session).toMatchObject({
      sessionId: 'concurrent',
      title: '聊天 · concurre'
    })
    expect(board.workItems.getItem(item.id).item.orcaSessions).toHaveLength(3)
    expect(launches()).toBe(2)
  } finally {
    board.store.close()
  }
})

it('记录待办的创建和完成会话，重开时清除完成记录', async () => {
  const root = await tempRoot()
  const board = await openWorkBoard(root, {}, boardOptions(root))
  try {
    const work = board.workItems
    const { identifier } = work.createItem({ title: '待办验收' })
    const todoId = randomUUID()
    const draft = { requestId: todoId, title: '核对文案', description: '旧说明' }
    const author = { actorType: 'agent', threadId: 'orca_session_id:author' }
    const reviewer = { actorType: 'agent', threadId: 'orca_session_id:reviewer' }
    work.changeTodoDraft(identifier, { ...draft, action: 'save' }, author)
    expect(work.listTodos(identifier).pendingCreations).toEqual([
      { ...draft, createdBy: 'agent', createdThreadId: author.threadId }
    ])
    expect(work.changeTodo(identifier, { ...draft, action: 'create' }, author).creationStatus).toBe(
      'created'
    )
    work.changeTodoDraft(identifier, { requestId: todoId, action: 'acknowledge' }, author)
    expect(work.listTodoDrafts(identifier).drafts).toEqual([])

    work.changeTodo(
      identifier,
      { todoId, action: 'update', description: '', ifRevision: 1 },
      author
    )
    work.changeTodo(identifier, { todoId, action: 'complete', ifRevision: 2 }, reviewer)
    expect(work.listTodos(identifier).todos).toMatchObject([
      {
        id: todoId,
        title: draft.title,
        description: '',
        revision: 3,
        createdBy: 'agent',
        createdThreadId: author.threadId,
        completedBy: 'agent',
        completedThreadId: reviewer.threadId,
        completedAt: expect.any(String)
      }
    ])
    work.changeTodo(identifier, { todoId, action: 'reopen', ifRevision: 3 }, reviewer)
    expect(work.listTodos(identifier).todos).toMatchObject([
      { revision: 4, completedAt: null, completedBy: null, completedThreadId: null }
    ])
    work.changeTodo(identifier, { todoId, action: 'delete', ifRevision: 4 }, author)
    expect(work.listTodos(identifier)).toEqual({ todos: [], pendingCreations: [] })
  } finally {
    board.store.close()
  }
})

it('旧库损坏时保留原文件，不发布半成品；修复后可以重试', async () => {
  const root = await tempRoot()
  const legacyPath = path.join(root, 'legacy.db')
  await writeFile(legacyPath, '损坏的测试文件')
  const options = { legacyPath, configPaths: [] }
  await expect(openWorkBoard(root, {}, options)).rejects.toThrow()
  expect(await readFile(legacyPath, 'utf8')).toBe('损坏的测试文件')
  await expect(readFile(path.join(root, 'work-board', 'control-center.db'))).rejects.toMatchObject({
    code: 'ENOENT'
  })
  await rm(legacyPath)
  const board = await openWorkBoard(root, {}, options)
  try {
    expect(board.workItems.getSnapshot().items).toEqual([])
  } finally {
    board.store.close()
  }
})

it('阶段 JSON 中的自动驾驶和交付摘要可独立回写，并同步专属工作区规则', async () => {
  const { board, item } = await coordinatorBoard()
  const work = board.workItems
  try {
    const { workspace } = await board.environments.prepare(item.id, {
      ifVersion: item.version,
      repositories: []
    })
    const file = path.join(workspace.workspacePath, 'AGENTS.md')
    const original = await readFile(file, 'utf8')
    await writeFile(file, `${original}\n保留的用户备注\n`)
    expect(item.autoPilotUntil).toBeNull()
    expect(item.deliverySummary).toBeNull()
    const pilot = work.setAutoPilot(item.id, { untilStage: 'tracking_review' })
    const instruction = workflowStageInstruction(pilot, 'prd_design_review')
    for (const content of [await readFile(file, 'utf8'), instruction]) {
      for (const rule of [
        'tracking_review',
        '强制刹车红线',
        '关键方案取舍',
        '独立交叉复核未通过',
        'UI 或埋点验收发现差异',
        'git merge',
        '数据库变更',
        '协助登录',
        'orca work delivery set'
      ]) {
        expect(content).toContain(rule)
      }
    }
    work.setDelivery(item.id, {
      prUrls: ['https://github.com/demo/app/pull/7'],
      risks: ['待确认兼容性']
    })
    work.setStage(item.id, { stage: 'prd_design_review', status: 'done' })
    work.setDelivery(item.identifier, {
      reviewStatus: 'passed',
      reviewSummary: '复核通过',
      uiSummary: '两种布局已验收',
      trackingSummary: '已核对上报'
    })
    const saved = (await board.get(item.identifier)).item
    expect(saved.deliverySummary).toEqual({
      prUrls: ['https://github.com/demo/app/pull/7'],
      risks: ['待确认兼容性'],
      reviewStatus: 'passed',
      reviewSummary: '复核通过',
      uiSummary: '两种布局已验收',
      trackingSummary: '已核对上报',
      updatedAt: expect.any(String)
    })
    expect(Object.keys(saved.workflowStages)).toEqual(['prd_design_review'])
    expect(saved.autoPilotUntil).toBe('tracking_review')
    const row = board.store.db
      .prepare('SELECT workflow_stages_json FROM work_items WHERE id=?')
      .get(item.id)
    expect(JSON.parse(row.workflow_stages_json)).toEqual({
      ...saved.workflowStages,
      $meta: { autoPilotUntil: 'tracking_review', delivery: saved.deliverySummary }
    })
    expect(() => work.setAutoPilot(item.id, { untilStage: 'verify' })).toThrow('截止阶段')
    expect(
      work.updateItem(item.id, { ifVersion: saved.version, workflowPreset: 'quick_fix' })
        .autoPilotUntil
    ).toBeNull()
    work.setAutoPilot(item.id, { untilStage: 'verify' })
    expect(work.setAutoPilot(item.id, { untilStage: null }).deliverySummary).toEqual(
      saved.deliverySummary
    )
    const disabled = await readFile(file, 'utf8')
    expect(disabled).not.toContain('强制刹车红线')
    expect(disabled).toContain('保留的用户备注')
  } finally {
    board.store.close()
  }
})

it('快速开工提取链接、标题与场景，兼容纯链接和纯文本', () => {
  expect(
    parseQuickIntakeInput(
      '调整邀请入口 https://team.feishu.cn/wiki/abc\n设计 https://www.figma.com/design/A，缺陷 https://qse.example.com/t/7。'
    )
  ).toEqual({
    title: '调整邀请入口',
    workflowPreset: 'quick_fix',
    resources: [
      { name: '飞书文档', url: 'https://team.feishu.cn/wiki/abc' },
      { name: 'Figma 设计稿', url: 'https://www.figma.com/design/A' },
      { name: 'QSE 缺陷', url: 'https://qse.example.com/t/7' }
    ]
  })
  expect(parseQuickIntakeInput('https://team.larksuite.com/docx/abc')).toMatchObject({
    title: '飞书文档',
    workflowPreset: 'standard'
  })
  expect(
    parseQuickIntakeInput('https://github.com/demo/app,https://example.org/wiki/Page_(UI)')
      .resources
  ).toEqual([
    { name: 'GitHub 链接', url: 'https://github.com/demo/app' },
    { name: 'example.org', url: 'https://example.org/wiki/Page_(UI)' }
  ])
  expect(parseQuickIntakeInput('修复启动闪退')).toEqual({
    title: '修复启动闪退',
    resources: [],
    workflowPreset: 'quick_fix'
  })
  expect(parseQuickIntakeInput('调整邀请入口')).toEqual({
    title: '调整邀请入口',
    resources: [],
    workflowPreset: 'standard'
  })
})
