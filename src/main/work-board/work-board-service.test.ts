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

it('工作项支持修改、删除和撤销，并发打开主控只准备一个空 Workspace 和一条会话', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orca-board-'))
  roots.push(root)
  const config = path.join(root, 'config.json')
  await writeFile(config, JSON.stringify({ workspaceRoot: path.join(root, 'workspaces') }))
  const repoId = randomUUID()
  const metadata = new Map<string, { coordinatorKey?: string | null }>()
  const host = {
    getWorktreePs: async () => ({
      worktrees: [...metadata].map(([selector, data]) => ({
        worktreeId: selector.slice(3),
        hostId: 'local',
        ...data
      }))
    }),
    listVisibleRepos: () => [],
    updateProjectHostSetup: async () => {},
    showManagedWorktree: async (id: string) => metadata.get(id) ?? {},
    updateManagedWorktreeMeta: async (id: string, patch: { coordinatorKey?: string }) =>
      metadata.set(id, { ...metadata.get(id), ...patch }),
    addRepo: async (directory: string) => ({ id: repoId, path: directory, kind: 'folder' })
  }
  const board = await openWorkBoard(root, host, {
    legacyPath: path.join(root, 'absent.db'),
    configPaths: [config]
  })
  try {
    const item = board.workItems.createItem({ title: '迁移验收' })
    const changed = board.workItems.updateItem(item.id, {
      title: '主控验收',
      ifVersion: item.version
    })
    board.deleteItem(item.id, { ifVersion: changed.version })
    expect((await board.list()).items).toHaveLength(0)
    board.undoDelete(item.id)
    let launches = 0
    const launch = async (selector: string) => {
      launches++
      return {
        worktreeId: selector.slice(3),
        outcome: { kind: 'structured', sessionId: randomUUID() }
      }
    }
    const [first, second] = await Promise.all([
      board.openCoordinator(item.id, undefined, launch),
      board.openCoordinator(item.identifier, undefined, launch)
    ])
    expect(launches).toBe(1)
    expect(second.key).toBe(first.key)
    const { item: bound, workspace } = board.environments.getContext(item.id)
    expect(bound.status).toBe('in_progress')
    expect(bound.workspaceBinding).toBe('exclusive')
    expect(bound.orcaCoordinator).toBe(first.key)
    expect(metadata.get(`id:${first.session.worktreeId}`)?.coordinatorKey).toBe(first.key)
    const selector = `id:${first.session.worktreeId}`
    metadata.set(selector, {})
    await board.list()
    expect(metadata.get(selector)?.coordinatorKey).toBe(first.key)
    for (const coordinatorKey of ['orca:chat:replacement', null]) {
      metadata.set(selector, { coordinatorKey })
      await board.openCoordinator(item.id, undefined, launch)
      expect(metadata.get(selector)?.coordinatorKey).toBe(coordinatorKey)
    }
    expect(launches).toBe(1)
    expect(bound.orcaSessions).toHaveLength(1)
    expect(workspace.repositories).toEqual([])
    expect(await readFile(path.join(workspace.workspacePath, 'AGENTS.md'), 'utf8')).toContain(
      '主控验收'
    )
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
