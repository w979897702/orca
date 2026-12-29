import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { removeShell, workspaceShell } from './workspace-shells.mjs'
import { coordinatorBoard, directBoard, tempRoot } from './work-board-service.fixture'

it.each(['done', 'canceled'])('切换到 %s 后不等待设备租约释放即可撤销', async (status) => {
  const { board, item } = await coordinatorBoard()
  const release = Promise.withResolvers<void>()
  let releasing: string | undefined
  board.workspaces.deviceLease.release = async ({ workId }: { workId: string }) => {
    releasing = workId
    await release.promise
    return { released: [] }
  }
  try {
    const updated = await board.mutate('update', item.id, { ifVersion: item.version, status }, {})
    expect(releasing).toBe(item.identifier)
    const restored = await board.mutate(
      'update',
      item.id,
      {
        ifVersion: updated.version,
        status: item.status
      },
      {}
    )
    expect(restored.status).toBe(item.status)
  } finally {
    release.resolve()
    board.store.close()
  }
})

it.each(['todo', 'in_progress'])('从 %s 确认完成时拒绝漏掉新增待办的旧确认', async (status) => {
  const { board } = await coordinatorBoard()
  onTestFinished(() => board.store.close())
  board.workspaces.deviceLease.release = async () => ({ released: [] })
  const item = board.workItems.createItem({ title: '交付确认', status })
  const requestId = randomUUID()
  const draft = { requestId, title: '复核交付', description: '' }
  board.workItems.changeTodoDraft(item.id, { ...draft, action: 'save' }, {})
  board.workItems.changeTodo(item.id, { ...draft, action: 'create' }, {})
  board.workItems.changeTodoDraft(item.id, { requestId, action: 'acknowledge' }, {})
  const finish = (confirmedTodoIds: string[]) =>
    board.mutate(
      'update',
      item.id,
      { status: 'done', ifVersion: item.version, confirmedTodoIds },
      {}
    )
  await expect(finish([])).rejects.toThrow('未完成待办已变化')
  expect(board.workItems.getItem(item.id).item.status).toBe(status)
  expect(await finish([`${requestId}:1`])).toMatchObject({
    status: 'done',
    completedAt: expect.any(String)
  })
})

it.each(['done', 'canceled'])(
  '重新打开 %s 工作项时恢复归档工作区并保留阶段和主控',
  async (status) => {
    const { board, item, launch } = await coordinatorBoard()
    onTestFinished(() => board.store.close())
    board.workspaces.deviceLease.release = async () => ({ released: [] })
    const { key } = await board.openCoordinator(item.id, undefined, launch)
    const staged = board.workItems.setStage(item.id, { stage: 'prd_design_review', status: 'done' })
    const closed = await board.mutate('update', item.id, { status, ifVersion: staged.version }, {})
    await board.workspaces.archiveWorkspace(closed.workspaceId)
    const archived = board.workspaces.getWorkspace(closed.workspaceId)
    expect(archived.archivedAt).toBeTruthy()
    if (status === 'done') {
      expect(closed.completedAt).toBeTruthy()
      await removeShell(
        board.workspaces,
        await workspaceShell(board.workspaces, archived.workspacePath)
      )
    }
    await board.mutate('update', item.id, { status: 'in_review', ifVersion: closed.version }, {})
    const restored = board.environments.getContext(item.id)
    expect(restored.item).toMatchObject({
      status: 'in_review',
      completedAt: null,
      orcaCoordinator: key,
      workflowStages: { prd_design_review: { status: 'done' } }
    })
    expect(restored.workspace).toMatchObject({ id: archived.id, archivedAt: null })
    expect(await readFile(path.join(archived.workspacePath, 'AGENTS.md'), 'utf8')).toContain(
      '迁移验收'
    )
  }
)

async function cleanedWorkspace() {
  const { board, item, host, launch } = await coordinatorBoard()
  onTestFinished(() => board.store.close())
  board.workspaces.deviceLease.release = async () => ({ released: [] })
  const { workspace, item: current } = await board.environments.prepare(item.id, {
    repositories: [],
    ifVersion: item.version
  })
  const done = board.workItems.updateItem(item.id, { ifVersion: current.version, status: 'done' })
  await board.workspaces.archiveWorkspace(workspace.id)
  await removeShell(
    board.workspaces,
    await workspaceShell(board.workspaces, workspace.workspacePath)
  )
  const activate = () =>
    board.workItems.moveItem(item.id, { targetStatus: 'todo', ifVersion: done.version })
  return { board, workspace, host, done, launch, activate }
}

it('移回待办时先重建工作区，再同步完整的主控上下文', async () => {
  const { board, workspace, done, launch } = await cleanedWorkspace()
  const item = await board.mutate(
    'update',
    done.id,
    { status: 'todo', ifVersion: done.version },
    {}
  )
  expect(item.contextSyncWarning).toBeUndefined()
  const content = await readFile(path.join(workspace.workspacePath, 'AGENTS.md'), 'utf8')
  expect(content).toContain('<!-- codex-control-center:agents:start -->')
  expect(content).toContain('<!-- codex-control-center:work-item:start -->')
  expect(content).toContain('迁移验收')
  expect((await board.openCoordinator(item.id, undefined, launch)).session.worktreeId).toContain(
    workspace.workspacePath
  )
})

it('恢复项目登记失败后保留活跃状态，可手动重建空壳和上下文', async () => {
  const { board, workspace, host, done } = await cleanedWorkspace()
  const add = host.addRepo
  host.addRepo = async () => {
    throw new Error('登记失败')
  }
  await expect(
    board.mutate('update', done.id, { status: 'todo', ifVersion: done.version }, {})
  ).rejects.toThrow('登记失败')
  expect(board.workItems.getItem(done.id).item.status).toBe('todo')
  expect(board.workspaces.getWorkspace(workspace.id).archivedAt).toBeTruthy()
  expect(existsSync(workspace.workspacePath)).toBe(false)
  host.addRepo = add
  expect((await board.restoreWorkspace(workspace.id)).archivedAt).toBeNull()
  expect(await readFile(path.join(workspace.workspacePath, 'AGENTS.md'), 'utf8')).toContain(
    '迁移验收'
  )
})

it('恢复过程中写入的用户文件不会被回滚删除', async () => {
  const { board, workspace, host, activate } = await cleanedWorkspace()
  activate()
  const file = path.join(workspace.workspacePath, 'notes.txt')
  host.addRepo = async () => {
    await writeFile(file, '保留')
    throw new Error('登记失败')
  }
  await expect(board.restoreWorkspace(workspace.id)).rejects.toThrow('登记失败')
  expect(await readFile(file, 'utf8')).toBe('保留')
})

it('恢复前拒绝越界或指向其他目录的工作区', async () => {
  const { board, workspace, activate } = await cleanedWorkspace()
  activate()
  const other = await tempRoot()
  const restore = () => board.restoreWorkspace(workspace.id)
  board.store.setWorkspaceRoot('relative-root')
  await expect(restore()).rejects.toThrow('绝对路径')
  board.store.setWorkspaceRoot(other)
  await expect(restore()).rejects.toThrow('直接子目录')
  expect(existsSync(workspace.workspacePath)).toBe(false)
  board.store.setWorkspaceRoot(path.dirname(workspace.workspacePath))
  await symlink(other, workspace.workspacePath, 'dir')
  await expect(restore()).rejects.toThrow('符号链接')
  expect(existsSync(path.join(other, 'AGENTS.md'))).toBe(false)
})

it('直连目录缺失时移回活跃态仍归档，手动恢复也不创建目录', async () => {
  const { board, directory } = await directBoard(await tempRoot())
  onTestFinished(() => board.store.close())
  board.workspaces.deviceLease.release = async () => ({ released: [] })
  const [item] = board.importDirectWorks({ items: [{ title: '直连', directory }] })
  const done = board.workItems.updateItem(item.id, { ifVersion: item.version, status: 'canceled' })
  await board.workspaces.archiveWorkspace(item.workspaceId)
  await rm(directory, { recursive: true })
  await board.mutate('update', item.id, { ifVersion: done.version, status: 'todo' }, {})
  expect(board.workspaces.getWorkspace(item.workspaceId).archivedAt).toBeTruthy()
  await expect(board.restoreWorkspace(item.workspaceId)).rejects.toThrow('ENOENT')
  expect(existsSync(directory)).toBe(false)
})
