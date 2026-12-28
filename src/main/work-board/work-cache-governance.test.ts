import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, it, vi, onTestFinished } from 'vitest'
import { coordinatorBoard, tempRoot } from './work-board-service.fixture'
import { runWorkBoardCommand } from './work-board-command.mjs'
import { inspectIosBuildCaches, removeIosBuildCache } from './ios-build-cache.mjs'
import { assertIdle } from './work-reclaim.mjs'

async function fixture(branchName?: string) {
  const context = await coordinatorBoard()
  const { board, item } = context
  onTestFinished(() => board.store.close())
  const dir = await tempRoot()
  const source = path.join(dir, 'source')
  const remote = path.join(dir, 'remote')
  const git = (...args: string[]) => board.workspaces.git.git(args, { cwd: dir })
  await git('init', '-b', 'main', source)
  await writeFile(path.join(source, 'README.md'), '源文件')
  await writeFile(
    path.join(source, '.gitignore'),
    '.tmp/\n.next/\nandroid/ButterflyLink/**/build/\n*.mp4.sb-*\n'
  )
  await git('-C', source, 'add', '.')
  const tree = await git('-C', source, 'write-tree')
  const head = await git(
    '-C',
    source,
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.org',
    'commit-tree',
    tree,
    '-m',
    '初始快照'
  )
  await git('-C', source, 'update-ref', 'HEAD', head)
  await git('clone', '--bare', source, remote)
  await git('-C', source, 'remote', 'add', 'origin', remote)
  await git('-C', source, 'fetch', 'origin')
  const repo = await board.workspaces.importLocalRepository({
    localPath: source,
    name: 'mobile',
    defaultBranch: 'main'
  })
  const { workspace } = await board.environments.prepare(item.id, {
    repositories: [{ repositoryId: repo.id, baseBranch: 'main', branchName }],
    ifVersion: item.version
  })
  await board.workspaces.jobs.get(workspace.id)
  const space = board.workspaces.getWorkspace(workspace.id)
  expect(space.status, space.repositories[0].error).toBe('ready')
  const root = space.repositories[0].worktreePath
  function finish(days = 4) {
    const now = Date.UTC(2026, 0, 5)
    vi.setSystemTime(now)
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const current = board.workItems.getItem(item.id).item
    board.workItems.updateItem(item.id, { status: 'done', ifVersion: current.version })
    board.store.db
      .prepare('UPDATE work_items SET completed_at=? WHERE id=?')
      .run(new Date(now - days * 86400000).toISOString(), item.id)
  }
  async function execute(previewId: string, mode: string, forceWorkspaceIds: string[] = []) {
    board.cleanup.execute({ previewId, mode, forceWorkspaceIds })
    await vi.waitFor(() => expect(board.cleanup.getJob(previewId).job?.status).toBe('completed'), {
      timeout: 12000
    })
    return board.cleanup.getJob(previewId).job.result.results[0]
  }
  return { ...context, space, root, git, finish, remote, head, execute }
}

// 临时仓库要经过检出、完整清理和重新检出，预留 20 秒。
it('完整清理后移回进行中，重新登记项目、迁移主控并离线检出原工作分支', async () => {
  const { board, rows, records, item, launch, launches, space, git, root, head, execute } =
    await fixture('feature/prior')
  board.workspaces.deviceLease.release = async () => ({ released: [] })
  const { session, key } = await board.openCoordinator(item.id, undefined, launch)
  records.set(session.sessionId, {
    provider: 'codex',
    conversationName: '旧主控',
    location: { executionHostId: 'local', workspaceId: session.worktreeId }
  })
  const current = board.workItems.getItem(item.id).item
  const done = await board.mutate(
    'update',
    item.id,
    { status: 'done', ifVersion: current.version },
    {}
  )
  const preview = await board.cleanup.preview({
    workItemId: item.id,
    includeOrcaProjects: true,
    rootContents: true,
    mode: 'full'
  })
  const result = await execute(preview.previewId!, 'full')
  expect(result.status, result.message).toBe('cleaned')
  expect(existsSync(space.workspacePath)).toBe(false)
  expect(rows.size).toBe(0)
  const reopened = await board.mutate(
    'move',
    item.id,
    { targetStatus: 'in_progress', ifVersion: done.version },
    {}
  )
  expect(reopened.contextSyncWarning).toBeUndefined()
  const restored = board.workspaces.getWorkspace(space.id)
  expect(restored.archivedAt).toBeNull()
  expect(restored.repositories[0].status).toBe('cleaned')
  const [linked] = reopened.orcaSessions
  expect(linked.worktreeId).not.toBe(session.worktreeId)
  expect(rows.get(linked.worktreeId)?.path).toBe(space.workspacePath)
  expect((await board.openCoordinator(item.id, undefined, launch)).key).toBe(key)
  expect(launches()).toBe(1)
  const repository = space.repositories[0]
  await git(
    '-C',
    repository.sourcePath,
    'remote',
    'set-url',
    'origin',
    path.join(repository.sourcePath, 'offline')
  )
  await board.workspaces.addRepository(space.id, { repositoryId: repository.repositoryId })
  await board.workspaces.jobs.get(space.id)
  const [repo] = board.workspaces.getWorkspace(space.id).repositories
  expect(repo, repo.error).toMatchObject({
    status: 'ready',
    baseBranch: 'main',
    baseCommit: head,
    branchName: 'feature/prior'
  })
  expect(await git('-C', root, 'branch', '--show-current')).toBe('feature/prior')
}, 20000)

it('占用统计可并行，不修改预检记录，也不阻塞正式预检和回收', async () => {
  const { board, item, finish } = await fixture()
  finish()
  const preview = (mode: string) => board.cleanup.preview({ workItemId: item.id, mode })
  const pending = Promise.withResolvers<boolean>()
  const inspect = vi.spyOn(board.workspaces.git, 'inspectWorkspaceDirectory')
  inspect.mockReturnValueOnce(pending.promise)
  board.cleanup.previews.set('expired', { expiresAt: 0 })
  const usage = preview('usage')
  try {
    expect((await preview('usage')).entries[0]).toMatchObject({ retained: true })
    expect([...board.cleanup.previews.keys()]).toEqual(['expired'])
    const full = preview('full')
    await expect(preview('cache')).rejects.toThrow('正在预检')
    expect((await full).entries[0].status).toBe('ready')
    expect((await preview('cache')).previewId).toBeTruthy()
    expect(await board.maintenance.reclaim()).toMatchObject([{ status: 'skipped' }])
  } finally {
    pending.resolve(true)
    inspect.mockRestore()
    await usage
  }
})

// 创建真实 Git 工作树，预览和删除前都要逐项启动子进程核对文件，预留 20 秒。
it('只删忽略的白名单构建产物，跳过未跟踪、已暂存、嵌套仓库和符号链接', async () => {
  const { board, root, item, execute } = await fixture()
  const files = [
    '.tmp/ios-abc/object',
    'android/ButterflyLink/app/build/apk',
    'rec.mp4.sb-123',
    '.next/build/data',
    '.tmp/log.sb-12'
  ]
  const keep = [
    'README.md',
    '.tmp/ios-project/.git/config',
    'app/build/code.kt',
    'work.txt',
    'android/ButterflyLink/app/src/build/code.kt',
    'dist/src.js'
  ]
  for (const name of [...files, ...keep]) {
    const file = path.join(root, name)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, '保留或清理')
  }
  await symlink(path.join(root, 'app'), path.join(root, '.tmp/ios-other'))
  await mkdir(path.join(root, '.tmp/ios-staged'))
  await writeFile(path.join(root, '.tmp/ios-staged/code'), '保留')
  await board.workspaces.git.git(['-C', root, 'add', '-f', '.tmp/ios-staged/code'])
  const preview = await board.cleanup.preview({ workItemId: item.identifier, mode: 'cache' })
  expect(preview.entries[0].cacheBytes, preview.entries[0].reason).toBeGreaterThan(0)
  const result = await execute(preview.previewId!, 'cache')
  expect(result.releasedBytes).toBe(preview.entries[0].cacheBytes)
  for (const file of files) {
    expect(existsSync(path.join(root, file)), file).toBe(false)
  }
  for (const file of [...keep, '.git', '.tmp/ios-staged/code', '.tmp/ios-other']) {
    expect(existsSync(path.join(root, file)), file).toBe(true)
  }
}, 20000)

// 需要多次执行 git worktree list 并等待两次异步清理任务结束，预留 20 秒。
it('仅确认后清除指向已失效 gitdir 的残余，完整保留分支', async () => {
  const { board, space, root, item, execute, finish } = await fixture()
  finish()
  const marker = await readFile(path.join(root, '.git'), 'utf8')
  const dir = marker.trim().slice(8)
  expect(path.dirname(dir)).toBe(path.join(space.repositories[0].sourcePath, '.git', 'worktrees'))
  const backlink = path.join(dir, 'gitdir')
  const alias = path.join(await tempRoot(), 'linked')
  await symlink(root, alias, 'dir')
  await writeFile(backlink, path.join(alias, '.git'))
  expect(
    await board.workspaces.git.inspectResidual(space.repositories[0], space.workspacePath)
  ).toBeNull()
  await writeFile(backlink, path.join(dir, 'missing', '.git'))
  const input = { workItemId: item.id, includeResiduals: true, rootContents: true }
  expect((await board.cleanup.preview(input)).entries[0].status).toBe('residual')
  await rm(dir, { recursive: true })
  const preview = await board.cleanup.preview(input)
  expect(preview.entries[0].status, preview.entries[0].reason).toBe('residual')
  const entry = preview.entries[0]
  if (!('residuals' in entry) || !Array.isArray(entry.residuals)) {
    throw new Error('缺少残留记录')
  }
  expect(entry.residuals[0].bytes).toBeGreaterThan(0)
  expect((await execute(preview.previewId!, 'full')).status).toBe('skipped')
  expect(existsSync(root)).toBe(true)
  const result = await execute((await board.cleanup.preview(input)).previewId!, 'full', [space.id])
  expect(result.status, result.message).toBe('cleaned')
  expect(existsSync(space.workspacePath)).toBe(false)
  expect(
    await board.workspaces.git.git([
      '-C',
      space.repositories[0].sourcePath,
      'branch',
      '--list',
      space.branchName
    ])
  ).toContain(space.branchName)
}, 20000)

it('工作区汇总空闲时，仍保留等待权限确认的会话', async () => {
  const workspacePath = await tempRoot()
  const row = {
    worktreeId: 'test',
    path: workspacePath,
    hostId: 'local',
    sidebarStatus: 'inactive',
    agents: [{ paneKey: 'chat:1', state: 'permission' }]
  }
  await expect(
    assertIdle(
      { getWorktreePs: () => ({ worktrees: [row] }) },
      {},
      {
        workspacePath,
        repositories: []
      }
    )
  ).rejects.toThrow('等待确认')
})

// 多轮巡检会调用 git ls-remote 查询临时裸仓库，最后还要移除真实工作树，预留 20 秒。
it('每日回收严格检查完成时间、修改、未跟踪、远端和运行态，清理后仍能读取历史记录', async () => {
  const { board, space, root, item, git, head, remote, finish, rows } = await fixture()
  finish(2)
  const reclaim = () => board.maintenance.reclaim()
  expect(await reclaim()).toHaveLength(0)
  board.store.db
    .prepare('UPDATE work_items SET completed_at=? WHERE id=?')
    .run('2020-01-01T00:00:00.000Z', item.id)
  expect((await reclaim())[0].status).toBe('skipped')
  await git('-C', remote, 'update-ref', `refs/heads/${space.branchName}`, head)
  const ahead = await git(
    '-C',
    root,
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.org',
    'commit-tree',
    'HEAD^{tree}',
    '-p',
    'HEAD',
    '-m',
    '仅本地提交'
  )
  await git('-C', root, 'update-ref', 'HEAD', ahead)
  expect((await reclaim())[0].status).toBe('skipped')
  await git('-C', root, 'update-ref', 'HEAD', head)
  const file = path.join(root, 'README.md')
  await writeFile(file, '修改')
  expect((await reclaim())[0].status).toBe('skipped')
  await writeFile(file, '源文件')
  await writeFile(`${file}.new`, '新文件')
  expect((await reclaim())[0].status).toBe('skipped')
  await rm(`${file}.new`)
  rows.set('test', {
    worktreeId: 'test',
    hostId: 'local',
    path: space.workspacePath,
    sidebarStatus: 'working'
  })
  expect((await reclaim())[0].status).toBe('skipped')
  expect(existsSync(root)).toBe(true)
  rows.clear()
  expect(await reclaim()).toMatchObject([{ status: 'cleaned', shell: true }])
  expect(existsSync(space.workspacePath)).toBe(false)
  expect((await board.get(item.id)).item.status).toBe('done')
}, 20000)

it.skipIf(process.platform !== 'darwin')(
  '真实路径散列同时识别新旧 iOS 槽位，持锁期间禁止删除',
  async () => {
    const root = await tempRoot()
    vi.stubEnv('TMPDIR', root)
    const workspace = path.join(root, 'workspace')
    const tree = path.join(workspace, 'mobile')
    await mkdir(tree, { recursive: true })
    const link = path.join(root, 'link')
    await symlink(workspace, link)
    const repo = { worktreePath: path.join(link, 'mobile'), sourcePath: root }
    const hash = createHash('sha1').update(tree).digest('hex').slice(0, 12)
    const slot = path.join(root, '.tmp', 'ios-derived', hash)
    const old = path.join(root, `paramia-ios-nx-${hash}`)
    for (const dir of [slot, old]) {
      await mkdir(path.join(dir, 'Debug'), { recursive: true })
      await writeFile(
        path.join(dir, 'Debug/info.plist'),
        JSON.stringify({ WorkspacePath: path.join(tree, 'ios/paramia-ios.xcodeproj') })
      )
    }
    await writeFile(path.join(slot, '.checkout_path'), tree)
    await writeFile(path.join(slot, '.last_used'), '1')
    const packageInfo = path.join(slot, 'Debug-pkg-Foo', 'info.plist')
    await mkdir(path.dirname(packageInfo))
    await mkdir(path.join(slot, 'Debug-device'))
    await writeFile(
      path.join(slot, 'Debug-device/info.plist'),
      JSON.stringify({
        WorkspacePath: path.join(tree, 'ios/paramia-ios.xcodeproj')
      })
    )
    for (const name of [
      '.active.lock',
      '.Debug.dd.lock',
      '.Debug-device.dd.lock',
      '.Debug-pkg-Foo.dd.lock'
    ]) {
      await writeFile(path.join(slot, name), '')
    }
    const inspect = () => inspectIosBuildCaches(repo, link)
    await writeFile(
      packageInfo,
      JSON.stringify({ WorkspacePath: path.join(workspace, 'mobile-other/Foo') })
    )
    expect((await inspect())[0].reason).toContain('工程路径')
    await writeFile(
      packageInfo,
      JSON.stringify({ WorkspacePath: path.join(tree, 'ios/Packages/Foo') })
    )
    const caches = await inspect()
    expect(caches.map((c) => c.reason)).toEqual(['', ''])
    for (const name of ['.active.lock', '.Debug.dd.lock']) {
      const lock = path.join(slot, name)
      const ready = path.join(root, `${name}.ready`)
      const stop = path.join(root, `${name}.stop`)
      const running = runWorkBoardCommand(
        '/usr/bin/python3',
        [
          '-I',
          '-c',
          `import fcntl,sys,time,os
f=open(sys.argv[1],"r")
fcntl.flock(f,fcntl.LOCK_SH)
open(sys.argv[2],"w").close()
while not os.path.exists(sys.argv[3]):time.sleep(.05)`,
          lock,
          ready,
          stop
        ],
        { timeout: 20000 }
      )
      try {
        await vi.waitFor(() => expect(existsSync(ready)).toBe(true))
        expect((await inspect())[0].reason).toContain(name)
        await expect(
          removeIosBuildCache(caches[0], { repositories: [repo], workspacePath: link }, () => {})
        ).rejects.toThrow(name)
        expect(existsSync(slot)).toBe(true)
      } finally {
        await writeFile(stop, '')
        await running
      }
    }
    for (const cache of caches) {
      await removeIosBuildCache(cache, { repositories: [repo], workspacePath: link }, () => {})
    }
    expect(existsSync(slot) || existsSync(old)).toBe(false)
  },
  60000
)

it('软链根目录按真实路径清理历史空壳，保留用户补充和仍在使用的工作区', async () => {
  const { board, item } = await coordinatorBoard()
  onTestFinished(() => board.store.close())
  const root = await tempRoot()
  const alias = path.join(root, 'alias')
  const actual = path.join(root, 'actual')
  await mkdir(actual)
  await symlink(actual, alias, 'dir')
  board.store.setWorkspaceRoot(alias)
  const { workspace } = await board.environments.prepare(item.id, {
    ifVersion: item.version,
    repositories: []
  })
  expect(path.dirname(workspace.workspacePath)).toBe(actual)
  expect(
    await board.workspaces.git.inspectWorkspaceDirectory({
      workspacePath: workspace.workspacePath,
      workspaceRoot: alias
    })
  ).toBe(true)
  const file = path.join(workspace.workspacePath, 'AGENTS.md')
  const content = await readFile(file, 'utf8')
  expect((await board.cleanup.preview()).shells).toHaveLength(0)
  const current = board.workItems.getItem(item.id).item
  board.workItems.updateItem(item.id, { status: 'done', ifVersion: current.version })
  await board.workspaces.archiveWorkspace(workspace.id)
  const preview = await board.cleanup.preview()
  expect(preview.shells).toHaveLength(1)
  await writeFile(file, `${content}\n手写说明`)
  board.cleanup.execute({ previewId: preview.previewId, mode: 'shells', forceWorkspaceIds: [] })
  await vi.waitFor(() =>
    expect(board.cleanup.getJob(preview.previewId).job.status).toBe('completed')
  )
  expect(existsSync(file)).toBe(true)
  await writeFile(file, content)
  await board.maintenance.reclaim()
  expect(existsSync(workspace.workspacePath)).toBe(false)
})

it('按仓库交付时增删 mobile 同步工作项区块，只清理已隐藏的 FACT 截止阶段', async () => {
  const { board, space, item } = await fixture('work/fact')
  const work = board.workItems
  const current = () => work.getItem(item.id).item
  const file = path.join(space.workspacePath, 'AGENTS.md')
  const rules = () => readFile(file, 'utf8')
  const mobile = space.repositories[0].repositoryId
  work.updateItem(item.id, { ifVersion: current().version, deliveryScope: 'custom' })
  const pilot = { untilStage: 'fact_audit' }
  work.setAutoPilot(item.id, pilot)
  await writeFile(file, `${await rules()}\n手动补充内容\n`)
  board.store.createRepository({
    id: 'platform',
    name: 'platform',
    remoteUrl: 'https://github.com/demo/platform',
    defaultBranch: 'main',
    sourcePath: await tempRoot(),
    sourceType: 'local'
  })
  board.store.addWorkspaceRepository(space.id, {
    repositoryId: 'platform',
    baseBranch: 'main',
    worktreePath: path.join(space.workspacePath, 'platform')
  })
  board.store.setWorkspaceRepositoryStatus(space.id, 'platform', 'cleaned')
  expect(await rules()).toContain('自动驾驶至 fact_audit')
  await board.workspaces.removeRepository(space.id, mobile)
  expect(current().autoPilotUntil).toBeNull()
  expect(await rules()).not.toContain('fact_audit')
  await board.workspaces.addRepository(space.id, {
    repositoryId: mobile,
    baseBranch: 'main',
    branchName: 'work/fact-again'
  })
  await board.workspaces.jobs.get(space.id)
  const restored = board.workspaces
    .getWorkspace(space.id)
    .repositories.find((r: { repositoryId: string }) => r.repositoryId === mobile)
  expect(restored.status, restored.error).toBe('ready')
  expect(await rules()).toContain('- fact_audit：')
  work.setStage(item.id, { stage: 'fact_audit', status: 'done' })
  work.setAutoPilot(item.id, pilot)
  await board.workspaces.removeRepository(space.id, mobile)
  expect(current().autoPilotUntil).toBe('fact_audit')
  expect(await rules()).toContain('自动驾驶至 fact_audit')
  expect(await rules()).toContain('手动补充内容')
}, 20000)
