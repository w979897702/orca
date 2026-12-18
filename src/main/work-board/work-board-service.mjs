import { createBoardReader } from './board-read-model.mjs'
import { boardMaintenance } from './board-maintenance.mjs'
import { boardSpaces } from './board-workspaces.mjs'
import { workResources } from './work-resources.mjs'
import { createFeatureUsageService } from './feature-usage-service.mjs'
import { createDocWatch } from './doc-watch-service.mjs'
import { deviceConsole } from './simulator-console.mjs'
import { workBoardReviewActions } from './work-board-data-review.mjs'
import { agentFor, addSessionTimes, latestAgentSummary } from './work-board-session-activity.mjs'
import {
  indexWorkspacePaths,
  workBoardRunning,
  projectLinkedSessions
} from './work-board-running.mjs'
import { byRecentSessionActivity } from '../../shared/work-items/work-board-session.ts'
import { directPath, isDirectWorkspace } from './direct-workspace.mjs'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { workStageResources } from '../../shared/work-items/quick-intake.ts'
import { createHash } from 'node:crypto'
import { access, realpath } from 'node:fs/promises'
import path from 'node:path'
import { workBoardPrefs } from './work-board-prefs-service.mjs'
import { openWorkBoardDatabase } from './work-board-database.mjs'
import { readRegisteredDeliveryImage } from './delivery-image.mjs'
import { MyOpenPrsService } from './my-open-prs-service.mjs'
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
async function localRows(host, { includeSidebarHidden = false } = {}) {
  const { worktrees } = await host.getWorktreePs(10000, true, false, undefined, {
    includeSidebarHidden
  })
  return worktrees.filter((row) => row.hostId === 'local' && !row.isArchived)
}

function coordinatorRow(matching) {
  // Work 创建的文件夹项目以根工作区为入口，同路径还可能列出独立工作区实例。
  return matching.find((row) => row.isMainWorktree) ?? matching[0]
}

function linkedSession(item, key) {
  return item.orcaSessions?.find((session) => sessionKey(session) === key)
}

export async function openWorkBoard(
  userData,
  host,
  options,
  usage = createFeatureUsageService(userData)
) {
  const { store, items, config } = await openWorkBoardDatabase(userData, options)
  const workItems = new WorkItemService({
    store: items,
    syncItem: (item, stage) => environments.syncItem(item, stage)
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
  const directory = path.dirname(store.databasePath)
  const prefs = workBoardPrefs(directory, workItems)
  const myOpenPrs = new MyOpenPrsService(directory)
  const pr = new PrStatusService(directory, workItems, undefined, store)
  const calendar = new ReleaseCalendarService(directory)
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
  async function context(id, reviewCompletedWork = false) {
    let ctx = environments.getContext(id)
    if (ctx.workspace?.status === 'creating' && workspaces.jobs.has(ctx.workspace.id)) {
      await workspaces.jobs.get(ctx.workspace.id)
      ctx = environments.getContext(id)
    }
    if (
      ctx.item.status === 'canceled' ||
      (ctx.item.status === 'done' && !reviewCompletedWork) ||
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
    if (!isDirectWorkspace(workspace)) {
      await access(path.join(workspace.workspacePath, 'AGENTS.md'))
    }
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

  async function readCoordinator(item, row, rows, { includeTitle = true, initialize = true } = {}) {
    let key = row ? row.coordinatorKey : item.orcaCoordinator
    if (row && key === undefined && item.orcaCoordinator) {
      if (!initialize) {
        key = item.orcaCoordinator
      } else {
        const updated = await host.updateManagedWorktreeMeta(
          `id:${row.worktreeId}`,
          { coordinatorKey: item.orcaCoordinator },
          undefined,
          { initializeCoordinatorOnly: true }
        )
        key = updated.coordinatorKey === undefined ? item.orcaCoordinator : updated.coordinatorKey
      }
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
    for (const session of item.orcaSessions?.toSorted(byRecentSessionActivity) ?? []) {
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
  async function inheritSessions(item, matching) {
    const sessions = new Map((item.orcaSessions ?? []).map((s) => [sessionKey(s), s]))
    for (const row of matching) {
      for (const session of await host.listWorkspaceSessions(row.worktreeId)) {
        sessions.set(sessionKey(session), { ...sessions.get(sessionKey(session)), ...session })
      }
    }
    return { ...item, orcaSessions: [...sessions.values()] }
  }

  function boundDirectories() {
    return store.db
      .prepare(
        'SELECT DISTINCT w.workspace_path FROM workspaces w JOIN work_items i ON w.id=i.workspace_id WHERE i.deleted_at IS NULL'
      )
      .all()
      .map((r) => r.workspace_path)
  }
  async function display(
    inputItems,
    rows,
    includeStageContext = false,
    spaces = boardSpaces(store.db, inputItems)
  ) {
    const directories = boundDirectories()
    const matchingRows = await indexWorkspacePaths(rows, directories)
    const running = await workBoardRunning(rows, new Set(directories.flatMap(matchingRows)), host)
    const states = new Map()
    const decorated = []
    for (const entry of git.decorate(inputItems, spaces)) {
      const workspace = spaces.get(entry.workspaceId)
      const directory = workspace?.workspacePath
      const matching = matchingRows(directory)
      const primary = coordinatorRow(matching)
      const direct = isDirectWorkspace(workspace)
      const input = direct ? await inheritSessions(entry, matching) : entry
      const { orcaCoordinator: _legacy, ...item } = input
      if (direct) {
        item.directDirectory = true
      }
      const { key, session } = await readCoordinator(input, primary, rows, { initialize: false })
      if (key) {
        item.orcaCoordinator = key
        if (session && !linkedSession(input, key)) {
          item.orcaSessions = [...(input.orcaSessions ?? []), session]
        }
      }
      const { workspaceRunning, waitingPrompts, linkedWorkers } = running(
        matching,
        item.orcaSessions,
        !workspace?.archivedAt && !['done', 'canceled'].includes(item.status)
      )
      if (matching.length || workspaceRunning) {
        states.set(item.workspaceId, workspaceRunning)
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
      item.orcaSessions = projectLinkedSessions(rows, item.orcaSessions, linkedWorkers)
      decorated.push({
        ...item,
        orcaWorktreeIds: primary
          ? [primary, ...matching.filter((r) => r !== primary)].map((r) => r.worktreeId)
          : [],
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
        waitingPrompts,
        waiting: waitingPrompts.length > 0,
        hasHistorySessions: Boolean(
          (item.orcaSessions ?? []).length || item.execution.bindings.length
        )
      })
    }
    await addSessionTimes(
      host,
      rows,
      decorated.flatMap((item) => item.orcaSessions ?? [])
    )
    return projectWorkItems(decorated, [], { orcaStates: states }).items
  }
  async function registerWorkspace(item, directory, direct) {
    const repo =
      (await host.listVisibleRepos()).find(
        (repo) =>
          repo.path === directory &&
          !repo.connectionId &&
          (!repo.executionHostId || repo.executionHostId === 'local')
      ) ?? (await host.addRepo(directory, 'folder', undefined, workItemProjectName(item)))
    if ((!direct && repo.kind !== 'folder') || repo.path !== directory) {
      throw new Error('Orca 项目与 Work 文件夹不匹配')
    }
    const worktreeId = `${repo.id}::${directory}`
    const name = workItemProjectName(item)
    if (!direct && repo.displayName !== name) {
      await host.updateProjectHostSetup({
        setupId: repo.id,
        hostId: 'local',
        updates: { displayName: name }
      })
    }
    const root = await host.showManagedWorktree(`id:${worktreeId}`, 'local')
    if (!direct && root.displayName !== name) {
      await host.updateManagedWorktreeMeta(`id:${worktreeId}`, {
        displayName: name,
        displayNameIsPinned: true
      })
    }
    return { ...root, worktreeId }
  }
  function createDirectWork(input, actor) {
    return items.transaction(() => {
      const item = workItems.createItem(input, actor)
      const bound = environments.bindDirectDirectory(item.id, input.directDirectory, {
        ifVersion: item.version
      })
      return { ...bound, directDirectory: true }
    })
  }
  const rows = () => localRows(host, { includeSidebarHidden: true })
  const docWatch = createDocWatch(userData, workItems, store)
  const schedule = new ReleaseScheduleService(directory, workItems, environments)
  const sources = { pr, myOpenPrs, docWatch, calendar, schedule }
  const reader = createBoardReader({ host, items, prefs, workspaces, display, rows, ...sources })
  return {
    ...reader,
    maintenance: boardMaintenance({ items, git, display, rows, invalidate: reader.invalidate }),
    devices: deviceConsole(store, config, host.focusSimulatorWindow),
    ...workBoardReviewActions({ workItems, store, calendar, prefs }),
    createDirectWork,
    importDirectWorks({ items: entries, status }, actor) {
      return items.transaction(() =>
        entries.map(({ title, directory }) =>
          createDirectWork({ title, status, directDirectory: directory }, actor)
        )
      )
    },
    async listImportableWorkspaces() {
      const [rows, repos] = await Promise.all([localRows(host), host.listVisibleRepos()])
      const local = new Map(
        repos
          .filter((r) => !r.connectionId && (!r.executionHostId || r.executionHostId === 'local'))
          .map((r) => [r.id, r])
      )
      const used = new Set(boundDirectories())
      const result = []
      for (const row of rows) {
        const repo = local.get(row.repoId)
        if (
          (!repo && row.workspaceKind !== 'folder-workspace') ||
          !isWorkspaceDirectory(row.path)
        ) {
          continue
        }
        const directory = directPath(row.path)
        if (used.has(directory)) {
          continue
        }
        used.add(directory)
        result.push({
          worktreeId: row.worktreeId,
          path: directory,
          title:
            (repo?.path === row.path &&
            (row.displayName === row.branch?.replace(/^refs\/heads\//, '') || !row.displayName)
              ? repo.displayName
              : row.displayName) || path.basename(directory),
          kind:
            row.workspaceKind === 'folder-workspace' || repo?.kind === 'folder' ? 'folder' : 'git',
          pinned: Boolean(row.isPinned),
          sessionCount: (await host.listWorkspaceSessions(row.worktreeId)).length
        })
      }
      return result.sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title)
      )
    },
    usage,
    resource: workResources(workItems, workspaces),
    ...sources,
    readDeliveryImage(id, filePath) {
      return readRegisteredDeliveryImage(workItems.getItem(id).item.deliverySummary, filePath)
    },
    store,
    workItems,
    workspaces,
    environments,
    cleanup,
    ...prefs,
    async list({ includeStageContext = false } = {}) {
      const snapshot = workItems.getSnapshot()
      const rows = await localRows(host, { includeSidebarHidden: true })
      const spaces = boardSpaces(store.db, snapshot.items)
      return {
        ...snapshot,
        ...prefs.getBoardPreferences(snapshot.items),
        items: pr.discovery.decorate(
          await display(snapshot.items, rows, includeStageContext, spaces),
          { getWorkspace: (id) => spaces.get(id) }
        )
      }
    },
    async get(id) {
      const { item, workspace } = environments.getContext(id)
      const rows = await localRows(host, { includeSidebarHidden: true })
      const [projected] = await display([item], rows)
      return { item: projected, workspace, sessionAgents: await choices(projected, rows, true) }
    },
    coordinatorChoices(id) {
      return withItem(id, async (key) => {
        const { item, workspace } = await context(key)
        const rows = await localRows(host, { includeSidebarHidden: true })
        let input = item
        if (isDirectWorkspace(workspace)) {
          const matchingRows = await indexWorkspacePaths(rows, [workspace.workspacePath])
          input = await inheritSessions(item, matchingRows(workspace.workspacePath))
        }
        await addSessionTimes(host, rows, input.orcaSessions ?? [])
        return choices(input, rows)
      })
    },
    openCoordinator(id, selected, launch, reviewCompletedWork = false) {
      return withItem(id, async (id) => {
        const ctx = await context(id, reviewCompletedWork)
        const workspace = ctx.workspace
        const rows = await localRows(host, { includeSidebarHidden: true })
        const directory = workspace.workspacePath
        const matchingRows = await indexWorkspacePaths(rows, [directory])
        const matching = matchingRows(directory)
        const direct = isDirectWorkspace(workspace)
        const item = direct ? await inheritSessions(ctx.item, matching) : ctx.item
        let row = coordinatorRow(matching)
        if (!row) {
          const linked = linkedSession(item, item.orcaCoordinator || selected)
          if (linked) {
            const root = await host.showManagedWorktree(`id:${linked.worktreeId}`, 'local')
            row = { ...root, worktreeId: linked.worktreeId }
          } else if (selected && !item.orcaCoordinator) {
            throw new Error('请选择仍可打开的候选会话作为主控')
          } else {
            row = await registerWorkspace(item, directory, direct)
          }
        } else if (
          !direct &&
          row.coordinatorKey === undefined &&
          !item.orcaCoordinator &&
          !selected &&
          row.worktreeId === `${row.repoId}::${directory}`
        ) {
          row = await registerWorkspace(item, directory, direct)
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
        if (!linkedSession(ctx.item, key)) {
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
