import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { afterEach, expect, it } from 'vitest'
import { openWorkBoard } from './work-board-service.mjs'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true })
  }
})

it('保留旧库和 WAL 中已提交的数据，重开沿用 Orca 新库', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-board-'))
  roots.push(root)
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

type WorkspaceRow = {
  worktreeId: string
  path: string
  hostId: string
  coordinatorKey?: string | null
  displayName?: string
  agents?: {
    paneKey: string
    agentType: string
    orcaSessionId?: string
    conversationName?: string
    state: string
  }[]
}

async function coordinatorBoard() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-board-'))
  roots.push(root)
  const config = path.join(root, 'config.json')
  await writeFile(config, JSON.stringify({ workspaceRoot: path.join(root, 'workspaces') }))
  const repoId = randomUUID()
  const rows = new Map<string, WorkspaceRow>()
  const records = new Map<
    string,
    {
      provider: string
      location: { executionHostId: string; workspaceId: string }
      conversationName?: string
    }
  >()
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
  const board = await openWorkBoard(root, host, {
    legacyPath: path.join(root, 'absent.db'),
    configPaths: [config]
  })
  const item = board.workItems.createItem({ title: '迁移验收' })
  let launches = 0
  const launch = async (selector: string) => ({
    worktreeId: selector.slice(3),
    outcome: { kind: 'structured', sessionId: `launched-${++launches}` }
  })
  return { board, item, rows, records, launch, launches: () => launches }
}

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
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-board-'))
  roots.push(root)
  const board = await openWorkBoard(
    root,
    {},
    {
      legacyPath: path.join(root, 'absent.db'),
      configPaths: []
    }
  )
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
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-board-'))
  roots.push(root)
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
