import { workspaceKeyOfRow } from '../../shared/workspace/identity/workspace-scope.ts'
import { indexWorkspacePaths, workBoardRunning } from './work-board-running.mjs'

// 仅返回投递需要的索引，不向主进程传回会话内容。
export async function notificationScopes(worktrees, bindings) {
  const hosts = new Map([['local', []]])
  for (const row of worktrees) {
    if (!row.isArchived && row.hostId) {
      const rows = hosts.get(row.hostId) ?? []
      rows.push(row)
      hosts.set(row.hostId, rows)
    }
  }
  const index = new Map()
  for (const [host, rows] of hosts) {
    index.set(host, await hostScopes(host, rows, host === 'local' ? bindings : []))
  }
  return index
}

async function hostScopes(host, rows, bindings) {
  const works = new Map()
  for (const { id, directory, ...session } of bindings) {
    const work = works.get(id) ?? { directory, sessions: [] }
    if (session.sessionId) {
      work.sessions.push(session)
    }
    works.set(id, work)
  }
  const directories = [...works.values()].map((work) => work.directory).filter(Boolean)
  const matching = await indexWorkspacePaths(rows, directories)
  const bound = new Set(directories.flatMap(matching))
  const running = await workBoardRunning(rows, bound)
  const trees = new Map()
  const panes = new Map()
  const sessions = new Map()
  function register(key, roots, linked) {
    const { scope, agents, workspaceRunning } = running(roots, linked, false, true)
    const state = { key, running: workspaceRunning === true }
    for (const row of scope) {
      if (!trees.has(row.worktreeId)) {
        trees.set(row.worktreeId, state)
      }
    }
    for (const agent of agents) {
      if (agent.paneKey && !panes.has(agent.paneKey)) {
        panes.set(agent.paneKey, state)
      }
    }
    return state
  }
  for (const [id, work] of works) {
    const state = register(`work:${id}`, matching(work.directory), work.sessions)
    for (const session of work.sessions) {
      if (!sessions.has(session.sessionId)) {
        sessions.set(session.sessionId, state)
      }
    }
  }

  const byId = new Map(rows.map((row) => [row.worktreeId, row]))
  const byKey = new Map(
    rows.map((row) => [row.workspaceKey ?? workspaceKeyOfRow(row.worktreeId), row])
  )
  const children = new Set()
  for (const row of rows) {
    if (byId.has(row.parentWorktreeId) || byKey.has(row.workspaceLineage?.parentWorkspaceKey)) {
      children.add(row)
    }
    for (const id of row.childWorktreeIds ?? []) {
      children.add(byId.get(id))
    }
  }
  // 先登记根工作区，遇到残缺或循环的派发关系也要保留可解析的工作区。
  for (const row of [...rows.filter((item) => !children.has(item)), ...rows]) {
    if (!trees.has(row.worktreeId)) {
      register(JSON.stringify([host, row.worktreeId]), [row], [])
    }
  }
  // 外部工作区的 worker 跟随派发者，同树的无关会话仍属于自己的根工作区。
  const agents = new Map(rows.flatMap((row) => (row.agents ?? []).map((a) => [a.paneKey, a])))
  for (const [pane, agent] of agents) {
    if (!pane) {
      continue
    }
    const seen = new Set([pane])
    let parent = agents.get(agent.parentPaneKey)
    while (parent && !seen.has(parent.paneKey) && !panes.get(pane)?.key.startsWith('work:')) {
      seen.add(parent.paneKey)
      panes.set(pane, panes.get(parent.paneKey))
      parent = agents.get(parent.parentPaneKey)
    }
    const sessionId = agent.orcaSessionId ?? /^structured-agent-session-([^:]+)/.exec(pane)?.[1]
    if (sessionId && !sessions.has(sessionId)) {
      sessions.set(sessionId, panes.get(pane))
    }
  }
  return { trees, panes, sessions }
}
