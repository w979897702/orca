import { createHash } from 'node:crypto'
import { access, realpath } from 'node:fs/promises'
import path from 'node:path'
import { openWorkBoardDatabase } from './work-board-database.mjs'
import { WorkItemService } from './work-item-service.mjs'
import { WorkItemWorkspaceService, workItemProjectName } from './work-item-workspace-service.mjs'
import { WorkspaceService } from './workspace-service.mjs'
import { WorkspaceGitStatus } from './workspace-git-status.mjs'
import { WorkItemCleanupService } from './work-item-cleanup-service.mjs'
import { projectWorkItems } from './work-item-display.mjs'
import { simulatorCandidates, unlockAndroidPhysicalDevice } from './simulator-pool.mjs'

function sessionKey(session) {
  return `orca:${session.kind}:${session.sessionId}`
}
function agentFor(rows, session) {
  if (!session) {
    return
  }
  return rows
    .find((row) => row.worktreeId === session.worktreeId)
    ?.agents?.find((agent) => {
      const tab = agent.paneKey?.split(':')[0]
      return (
        ['antigravity', 'codex'].includes(agent.agentType) &&
        (session.kind === 'chat'
          ? tab === `structured-agent-session-${session.sessionId}` ||
            (agent.orcaSessionId === session.sessionId &&
              tab?.startsWith('structured-agent-session-'))
          : tab === session.sessionId)
      )
    })
}
async function localRows(host) {
  const { worktrees } = await host.getWorktreePs(10000, true, false)
  return worktrees.filter((row) => row.hostId === 'local' && !row.isArchived)
}

export async function openWorkBoard(userData, host, options) {
  const { store, items, config } = await openWorkBoardDatabase(userData, options)
  const workItems = new WorkItemService({ store: items })
  const workspaces = new WorkspaceService({ store, config })
  const environments = new WorkItemWorkspaceService({ workItems, workspaces })
  const git = new WorkspaceGitStatus(workspaces)
  const cleanup = new WorkItemCleanupService({
    workItems,
    workspaces,
    projects: {
      list: () => host.listVisibleRepos(),
      remove: (id) => host.deleteProjectHostSetup({ setupId: id, hostId: 'local', force: true })
    }
  })
  const locks = new Map()
  const source = createHash('sha256').update(path.resolve(store.databasePath)).digest('hex')
  async function withItem(id, fn) {
    const key = workItems.getItem(id).item.id
    const pending = (locks.get(key) || Promise.resolve()).catch(() => {}).then(() => fn(key))
    locks.set(key, pending)
    try {
      return await pending
    } finally {
      if (locks.get(key) === pending) {
        locks.delete(key)
      }
    }
  }
  async function context(id) {
    let ctx = environments.getContext(id)
    if (
      ['done', 'canceled'].includes(ctx.item.status) ||
      ctx.item.blockedBy.some((dep) => dep.unavailable || dep.status !== 'done')
    ) {
      throw new Error('工作项、依赖或专属环境尚未就绪')
    }
    if (ctx.item.workspaceBinding === 'none') {
      ctx = await environments.prepare(id, { repositories: [], ifVersion: ctx.item.version })
    }
    const { workspace, item } = ctx
    if (
      item.workspaceBinding !== 'exclusive' ||
      !workspace?.workspaceAvailable ||
      workspace.archivedAt ||
      workspace.status !== 'ready'
    ) {
      throw new Error('工作项、依赖或专属环境尚未就绪')
    }
    if ((await realpath(workspace.workspacePath)) !== workspace.workspacePath) {
      throw new Error('工作区根目录已变化')
    }
    await access(path.join(workspace.workspacePath, 'AGENTS.md'))
    for (const repo of workspace.repositories) {
      if (
        repo.status !== 'ready' ||
        !repo.worktreePath ||
        path.dirname(repo.worktreePath) !== workspace.workspacePath ||
        (await realpath(repo.worktreePath)) !== repo.worktreePath
      ) {
        throw new Error('仓库尚未就绪或目录已变化')
      }
      await access(path.join(repo.worktreePath, '.git'))
    }
    return ctx
  }
  async function choices(item, rows) {
    const result = []
    let records
    for (const session of item.orcaSessions ?? []) {
      let agent = agentFor(rows, session)?.agentType
      if (!agent && session.kind === 'chat') {
        records ??= await host.openAgentSessionRecordStore()
        const record = await records.getRecord(session.sessionId)
        if (
          record?.location.executionHostId === 'local' &&
          record.location.workspaceId === session.worktreeId
        ) {
          agent = record.provider
        }
      }
      if (['antigravity', 'codex'].includes(agent)) {
        result.push({ key: sessionKey(session), title: session.title, agent })
      }
    }
    return result
  }
  function display(inputItems, rows) {
    const states = new Map()
    const decorated = git.decorate(inputItems).map((item) => {
      const directory = item.workspaceId && store.getWorkspace(item.workspaceId)?.workspacePath
      const matching = directory ? rows.filter((row) => row.path === directory) : []
      if (matching.length) {
        const statuses = matching.map((row) => row.sidebarStatus)
        states.set(
          item.workspaceId,
          statuses.some((status) => ['working', 'monitoring'].includes(status))
            ? true
            : statuses.every((status) =>
                  ['active', 'inactive', 'done', 'permission', 'failed', 'interrupted'].includes(
                    status
                  )
                )
              ? false
              : null
        )
      } else if (
        item.workspaceBinding === 'exclusive' &&
        (item.orcaSessions?.length || item.orcaCoordinator)
      ) {
        states.set(item.workspaceId, null)
      }
      const agent = agentFor(
        rows,
        (item.orcaSessions ?? []).find((s) => sessionKey(s) === item.orcaCoordinator)
      )
      return {
        ...item,
        waiting: Boolean(
          agent &&
          !agent.restoredUnconfirmed &&
          (agent.mainAgent?.state ?? agent.state) === 'waiting'
        ),
        hasHistorySessions: Boolean(
          (item.orcaSessions ?? []).length || item.execution.bindings.length
        )
      }
    })
    return projectWorkItems(decorated, [], { orcaStates: states }).items
  }
  return {
    store,
    workItems,
    workspaces,
    environments,
    cleanup,
    async list() {
      const snapshot = workItems.getSnapshot()
      const rows = await localRows(host)
      const missing = new Set(
        rows.filter((row) => row.coordinatorKey === undefined).map((row) => row.worktreeId)
      )
      for (const item of snapshot.items) {
        const session =
          item.orcaCoordinator &&
          item.orcaSessions?.find((s) => sessionKey(s) === item.orcaCoordinator)
        if (session && missing.has(session.worktreeId)) {
          await host.updateManagedWorktreeMeta(
            `id:${session.worktreeId}`,
            { coordinatorKey: item.orcaCoordinator },
            undefined,
            { initializeCoordinatorOnly: true }
          )
        }
      }
      return { ...snapshot, items: display(snapshot.items, rows) }
    },
    async get(id) {
      const { item, workspace } = environments.getContext(id)
      const rows = await localRows(host)
      const [projected] = display([item], rows)
      return { item: projected, workspace, sessionAgents: await choices(item, rows) }
    },
    coordinatorChoices(id) {
      return withItem(id, async (key) => choices((await context(key)).item, await localRows(host)))
    },
    openCoordinator(id, selected, launch) {
      return withItem(id, async (key) => {
        const { item, workspace } = await context(key)
        const finish = async (key, session) => {
          if (session) {
            const selector = `id:${session.worktreeId}`
            const root = await host.showManagedWorktree(selector, 'local')
            // 旧工作项首次打开时迁移。此后的改绑与显式清空由工作区拥有。
            if (root.coordinatorKey === undefined || !item.orcaCoordinator) {
              await host.updateManagedWorktreeMeta(
                selector,
                { coordinatorKey: key },
                undefined,
                item.orcaCoordinator ? { initializeCoordinatorOnly: true } : undefined
              )
            }
          }
          const current = items.getItem(item.id)
          const next =
            current.status === 'todo'
              ? items.updateItem(
                  item.id,
                  { status: 'in_progress' },
                  { ifVersion: current.version, actorType: 'system' }
                )
              : current
          const synced = environments.syncItem(next)
          if (synced.contextSyncWarning) {
            throw new Error(`主控已绑定，工作区上下文同步失败：${synced.contextSyncWarning}`)
          }
          return { key, session }
        }
        if (item.orcaCoordinator) {
          if (selected && selected !== item.orcaCoordinator) {
            throw new Error('主控已被其他窗口选定，请刷新看板')
          }
          return finish(
            item.orcaCoordinator,
            (item.orcaSessions ?? []).find((s) => sessionKey(s) === item.orcaCoordinator)
          )
        }
        if (selected) {
          if (!(await choices(item, await localRows(host))).some((c) => c.key === selected)) {
            throw new Error('请选择仍可打开的 Gemini 或 Codex 会话作为主控')
          }
          items.bindOrcaCoordinator(key, selected)
          return finish(
            selected,
            item.orcaSessions.find((s) => sessionKey(s) === selected)
          )
        }
        const directory = workspace.workspacePath
        const repo =
          (await host.listVisibleRepos()).find(
            (repo) =>
              repo.path === directory &&
              !repo.connectionId &&
              (!repo.executionHostId || repo.executionHostId === 'local')
          ) ?? (await host.addRepo(directory, 'folder', undefined, workItemProjectName(item)))
        if (repo.kind !== 'folder' || repo.path !== directory) {
          throw new Error('Orca 项目与 Work 文件夹不匹配')
        }
        const worktreeId = `${repo.id}::${directory}`
        const name = workItemProjectName(item)
        if (repo.displayName !== name) {
          await host.updateProjectHostSetup({
            setupId: repo.id,
            hostId: 'local',
            updates: { displayName: name }
          })
        }
        const root = await host.showManagedWorktree(`id:${worktreeId}`, 'local')
        if (root.displayName !== name) {
          await host.updateManagedWorktreeMeta(`id:${worktreeId}`, {
            displayName: name,
            displayNameIsPinned: true
          })
        }
        const result = await launch(`id:${worktreeId}`)
        if (result.worktreeId !== worktreeId || result.outcome.kind !== 'structured') {
          throw new Error('Gemini 主控需要当前工作区的原生聊天')
        }
        const session = {
          kind: 'chat',
          sessionId: result.outcome.sessionId,
          worktreeId,
          title: `Gemini 聊天 · ${result.outcome.sessionId.slice(0, 8)}`
        }
        items.linkOrcaSession(key, { ...session, source }, true)
        return finish(sessionKey(session), session)
      })
    },
    async simulator(action, input, owner) {
      if (!owner) {
        throw new Error('需要调用会话身份')
      }
      const { item } = workItems.getItem(input.id)
      if (action === 'status') {
        return { leases: store.simulatorLeases(item.identifier, input.platform) }
      }
      if (action === 'release') {
        return store.releaseSimulator(item.identifier, owner, input.platform, input.leaseId)
      }
      if (action === 'reclaim') {
        const session = (item.orcaSessions ?? []).find(
          (session) => sessionKey(session) === item.orcaCoordinator
        )
        const terminal = session?.kind === 'terminal' && agentFor(await localRows(host), session)
        const coordinatorCaller =
          session?.kind === 'chat' ? session.sessionId === owner : terminal?.orcaSessionId === owner
        return store.reclaimSimulator(
          item.identifier,
          coordinatorCaller ? item.orcaCoordinator : owner,
          input
        )
      }
      const result = store.acquireSimulator(
        item,
        owner,
        input.platform,
        await simulatorCandidates(input.platform, config)
      )
      if (input.platform === 'android' && result.status === 'acquired' && result.selector) {
        await unlockAndroidPhysicalDevice(result.selector, config)
      }
      return result
    },
    linkSession(id, input) {
      const { item } = workItems.getItem(id)
      items.linkOrcaSession(item.id, { ...input, source })
      return workItems.getItem(id)
    },
    async deleteWithCleanup(id, input) {
      const { item } = workItems.getItem(id)
      const result = await cleanup.cleanupForDeletion(id, input.ifVersion, () =>
        workItems.deleteItem(id, input)
      )
      environments.removeItem(item)
      return result
    },
    deleteItem(id, input) {
      const { item } = workItems.getItem(id)
      const result = workItems.deleteItem(id, input)
      environments.removeItem(item)
      return result
    },
    undoDelete(id) {
      const result = workItems.undoDeleteItem(id)
      environments.syncItem(items.getItem(id))
      return result
    }
  }
}
