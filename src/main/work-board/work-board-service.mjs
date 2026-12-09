import { workStageResources } from '../../shared/work-items/quick-intake.ts'
import { createHash } from 'node:crypto'
import { access, realpath } from 'node:fs/promises'
import path from 'node:path'
import { openWorkBoardDatabase } from './work-board-database.mjs'
import { readRegisteredDeliveryImage } from './delivery-image.mjs'
import { PrStatusService } from './pr-status-service.mjs'
import { ReleaseScheduleService } from './release-schedule-service.mjs'
import { ReleaseCalendarService } from './release-calendar-service.mjs'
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
      return session.kind === 'chat'
        ? tab === `structured-agent-session-${session.sessionId}` ||
            (agent.orcaSessionId === session.sessionId &&
              tab?.startsWith('structured-agent-session-'))
        : tab === session.sessionId
    })
}
function latestAgentSummary(coordinator, relatedAgents) {
  const candidates = relatedAgents.filter(
    (agent) => agent !== coordinator && agent.state === 'working'
  )
  if (coordinator) {
    candidates.push(coordinator)
  }
  for (const agent of candidates.sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (agent.restoredUnconfirmed) {
      continue
    }
    const fields =
      agent.state === 'working'
        ? [agent.toolName, agent.lastAssistantMessage, agent.taskTitle]
        : [agent.lastAssistantMessage]
    for (const field of fields) {
      const line = field?.trim().split(/\r?\n/, 1)[0]
      if (line) {
        return line.length > 120 ? `${line.slice(0, 119)}…` : line
      }
    }
  }
}

async function localRows(host) {
  const { worktrees } = await host.getWorktreePs(10000, true, false)
  return worktrees.filter((row) => row.hostId === 'local' && !row.isArchived)
}

function coordinatorRow(matching) {
  // Work 创建的文件夹项目以根工作区为入口，同路径还可能列出独立工作区实例。
  return matching.find((row) => row.isMainWorktree) ?? matching[0]
}

function linkedSession(item, key) {
  return item.orcaSessions?.find((session) => sessionKey(session) === key)
}

export async function openWorkBoard(userData, host, options) {
  const { store, items, config } = await openWorkBoardDatabase(userData, options)
  const workItems = new WorkItemService({
    store: items,
    syncItem: (item) => environments.syncItem(item)
  })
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
    if (ctx.workspace?.status === 'creating' && workspaces.jobs.has(ctx.workspace.id)) {
      await workspaces.jobs.get(ctx.workspace.id)
      ctx = environments.getContext(id)
    }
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
  async function chatRecord(session, optional) {
    try {
      const records = await host.openAgentSessionRecordStore()
      const record = await records.getRecord(session.sessionId)
      if (
        record?.location.executionHostId === 'local' &&
        record.location.workspaceId === session.worktreeId
      ) {
        return record
      }
    } catch (error) {
      if (!optional) {
        throw error
      }
      console.warn(`任务看板无法读取会话 ${session.sessionId} 的展示信息`, error)
    }
  }

  async function readCoordinator(item, row, rows, { includeTitle = true } = {}) {
    let key = row ? row.coordinatorKey : item.orcaCoordinator
    if (row && key === undefined && item.orcaCoordinator) {
      const updated = await host.updateManagedWorktreeMeta(
        `id:${row.worktreeId}`,
        { coordinatorKey: item.orcaCoordinator },
        undefined,
        { initializeCoordinatorOnly: true }
      )
      key = updated.coordinatorKey === undefined ? item.orcaCoordinator : updated.coordinatorKey
    }
    let session = linkedSession(item, key)
    if (row && key && !session) {
      const match = /^orca:(chat|terminal):(.+)$/.exec(key)
      if (match) {
        const [, kind, sessionId] = match
        session = { kind, sessionId, worktreeId: row.worktreeId }
        if (!includeTitle) {
          return { key, session }
        }
        const agent = agentFor(rows, session)
        let title =
          agent?.conversationName?.trim() || agent?.displayName?.trim() || agent?.taskTitle?.trim()
        if (!title && kind === 'chat') {
          title = (await chatRecord(session, true))?.conversationName?.trim()
        }
        session.title =
          title?.slice(0, 512) || `${kind === 'chat' ? '聊天' : '终端'} · ${sessionId.slice(0, 8)}`
      }
    }
    return { key, session }
  }

  async function choices(item, rows, optionalRecords = false) {
    const result = []
    for (const session of item.orcaSessions ?? []) {
      let agent = agentFor(rows, session)?.agentType
      if (!agent && session.kind === 'chat') {
        agent = (await chatRecord(session, optionalRecords))?.provider
      }
      if (['antigravity', 'codex', config.roleRouting.coordinator.agent].includes(agent)) {
        result.push({ key: sessionKey(session), title: session.title, agent })
      }
    }
    return result
  }
  async function display(inputItems, rows, includeStageContext = false) {
    const states = new Map()
    const decorated = []
    for (const input of git.decorate(inputItems)) {
      const { orcaCoordinator: _legacy, ...item } = input
      const workspace = item.workspaceId ? store.getWorkspace(item.workspaceId) : null
      const directory = workspace?.workspacePath
      const matching = directory ? rows.filter((row) => row.path === directory) : []
      const { key, session } = await readCoordinator(input, coordinatorRow(matching), rows)
      if (key) {
        item.orcaCoordinator = key
        if (session && !linkedSession(input, key)) {
          item.orcaSessions = [...(input.orcaSessions ?? []), session]
        }
      }
      if (matching.length) {
        const statuses = matching.map((row) => row.sidebarStatus)
        const workspaceRunning = statuses.some((status) =>
          ['working', 'monitoring'].includes(status)
        )
          ? true
          : statuses.every((status) =>
                ['active', 'inactive', 'done', 'permission', 'failed', 'interrupted'].includes(
                  status
                )
              )
            ? false
            : null
        states.set(item.workspaceId, workspaceRunning)
        if (
          item.workspaceBinding === 'exclusive' &&
          item.status === 'pending' &&
          workspaceRunning
        ) {
          try {
            const updated = items.updateItem(
              item.id,
              { status: 'in_progress' },
              { ifVersion: item.version, actorType: 'system' }
            )
            item.status = updated.status
            item.version = updated.version
            item.updatedAt = updated.updatedAt
          } catch (error) {
            if (error.code !== 'VERSION_CONFLICT') {
              console.warn(`任务看板无法将 ${item.identifier} 从搁置转为执行中`, error)
            }
          }
        }
      } else if (
        item.workspaceBinding === 'exclusive' &&
        (item.orcaSessions?.length || item.orcaCoordinator)
      ) {
        states.set(item.workspaceId, null)
      }
      const agent = agentFor(rows, session)
      const relatedAgents =
        item.workspaceBinding === 'exclusive'
          ? matching.flatMap((row) => row.agents ?? [])
          : (item.orcaSessions ?? []).map((s) => agentFor(rows, s)).filter(Boolean)
      const liveSummary = latestAgentSummary(agent, relatedAgents)
      decorated.push({
        ...item,
        ...(includeStageContext
          ? {
              stageContext: {
                description: item.description.slice(0, 300),
                resources: workStageResources(item.description, workspace?.resources ?? []).map(
                  ({ name, url }) => ({ name, url })
                ),
                androidSimulator: workspace?.androidSimulator ?? null,
                iosSimulator: workspace?.iosSimulator ?? null,
                archived: Boolean(workspace?.archivedAt)
              }
            }
          : {}),
        ...(liveSummary ? { liveSummary } : {}),
        waiting: Boolean(
          agent &&
          !agent.restoredUnconfirmed &&
          (agent.mainAgent?.state ?? agent.state) === 'waiting'
        ),
        hasHistorySessions: Boolean(
          (item.orcaSessions ?? []).length || item.execution.bindings.length
        )
      })
    }
    return projectWorkItems(decorated, [], { orcaStates: states }).items
  }
  async function registerWorkspace(item, directory) {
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
    return { ...root, worktreeId }
  }
  return {
    pr: new PrStatusService(path.dirname(store.databasePath), workItems),
    readDeliveryImage(id, filePath) {
      return readRegisteredDeliveryImage(workItems.getItem(id).item.deliverySummary, filePath)
    },
    schedule: new ReleaseScheduleService(path.dirname(store.databasePath), workItems, environments),
    calendar: new ReleaseCalendarService(path.dirname(store.databasePath)),
    store,
    workItems,
    workspaces,
    environments,
    cleanup,
    async list({ includeStageContext = false } = {}) {
      const snapshot = workItems.getSnapshot()
      const rows = await localRows(host)
      return { ...snapshot, items: await display(snapshot.items, rows, includeStageContext) }
    },
    async get(id) {
      const { item, workspace } = environments.getContext(id)
      const rows = await localRows(host)
      const [projected] = await display([item], rows)
      return { item: projected, workspace, sessionAgents: await choices(projected, rows, true) }
    },
    coordinatorChoices(id) {
      return withItem(id, async (key) => choices((await context(key)).item, await localRows(host)))
    },
    openCoordinator(id, selected, launch) {
      return withItem(id, async (id) => {
        const { item, workspace } = await context(id)
        const rows = await localRows(host)
        const directory = workspace.workspacePath
        let row = coordinatorRow(rows.filter((row) => row.path === directory))
        if (!row) {
          const linked = linkedSession(item, item.orcaCoordinator || selected)
          if (linked) {
            const root = await host.showManagedWorktree(`id:${linked.worktreeId}`, 'local')
            row = { ...root, worktreeId: linked.worktreeId }
          } else if (selected && !item.orcaCoordinator) {
            throw new Error('请选择仍可打开的候选会话作为主控')
          } else {
            row = await registerWorkspace(item, directory)
          }
        } else if (
          row.coordinatorKey === undefined &&
          !item.orcaCoordinator &&
          !selected &&
          row.worktreeId === `${row.repoId}::${directory}`
        ) {
          row = await registerWorkspace(item, directory)
        }
        const current = await readCoordinator(item, row, rows)
        let session = current.session
        if (current.key) {
          if (selected && selected !== current.key) {
            throw new Error('主控已被其他窗口选定，请刷新看板')
          }
          if (!session) {
            throw new Error('无法识别工作区的主对话会话')
          }
        } else if (selected) {
          if (!(await choices(item, rows)).some((choice) => choice.key === selected)) {
            throw new Error('请选择仍可打开的 Gemini 或 Codex 会话作为主控')
          }
          session = linkedSession(item, selected)
        } else {
          const { worktreeId } = row
          const result = await launch(`id:${worktreeId}`, config.roleRouting.coordinator)
          if (result.worktreeId !== worktreeId || result.outcome.kind !== 'structured') {
            throw new Error('主控需要当前工作区的原生聊天')
          }
          session = {
            kind: 'chat',
            sessionId: result.outcome.sessionId,
            worktreeId,
            title: `聊天 · ${result.outcome.sessionId.slice(0, 8)}`
          }
        }
        const key = sessionKey(session)
        if (!linkedSession(item, key)) {
          items.linkOrcaSession(id, { ...session, source }, row)
        }
        if (!current.key) {
          const updated = await host.updateManagedWorktreeMeta(
            `id:${row.worktreeId}`,
            { coordinatorKey: key },
            undefined,
            current.key === null ? { ifCoordinatorKey: null } : { initializeCoordinatorOnly: true }
          )
          if (updated.coordinatorKey !== key) {
            throw new Error('主控已被其他窗口选定，请刷新看板')
          }
        }
        if (item.orcaCoordinator !== key) {
          items.bindOrcaCoordinator(id, key)
        }
        const bound = items.getItem(id)
        const next =
          bound.status === 'todo'
            ? items.updateItem(
                id,
                { status: 'in_progress' },
                { ifVersion: bound.version, actorType: 'system' }
              )
            : bound
        const synced = environments.syncItem(next)
        if (synced.contextSyncWarning) {
          throw new Error(`主控已绑定，工作区上下文同步失败：${synced.contextSyncWarning}`)
        }
        return { key, session }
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
        const rows = await localRows(host)
        const workspace = item.workspaceId && store.getWorkspace(item.workspaceId)
        const row =
          workspace && coordinatorRow(rows.filter((row) => row.path === workspace.workspacePath))
        const { session } = await readCoordinator(item, row, rows, { includeTitle: false })
        const terminal = session?.kind === 'terminal' && agentFor(rows, session)
        const coordinatorCaller =
          session?.kind === 'chat' ? session.sessionId === owner : terminal?.orcaSessionId === owner
        return store.reclaimSimulator(item.identifier, coordinatorCaller, input)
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
    async linkSession(id, input) {
      const { item } = workItems.getItem(id)
      const row =
        typeof input.worktreeId === 'string' && input.worktreeId.startsWith('folder:')
          ? (await localRows(host)).find((row) => row.worktreeId === input.worktreeId)
          : undefined
      items.linkOrcaSession(item.id, { ...input, source }, row)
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
