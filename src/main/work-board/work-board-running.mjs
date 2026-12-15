import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { workspaceKeyOfRow } from '../../shared/workspace/identity/workspace-scope.ts'
import { agentFor, waitingPrompt, sortedWaitingPrompts } from './work-board-session-activity.mjs'

function running(state) {
  return state === 'working' || state === 'monitoring'
}

function isAgentRunning(agent) {
  return (
    !agent.restoredUnconfirmed &&
    (running(agent.mainAgent?.state ?? agent.state) ||
      (agent.state === 'working' &&
        agent.workingMode !== 'monitoring' &&
        agent.subagentObservation === 'live'))
  )
}

function rowRunningStatus(row) {
  const agents = row.agents ?? []
  if (agents.some(isAgentRunning) || row.hasIndependentWorkingTerminal) {
    return 'working'
  }
  // 旧主机只有汇总状态，不能把刚排除的残留 working 再算作独立终端。
  if (
    running(row.sidebarStatus) &&
    !agents.some((agent) => running(agent.state) || running(agent.mainAgent?.state))
  ) {
    return 'working'
  }
  if (row.unverifiableTerminalCount || row.sidebarStatus === 'unconfirmed') {
    return 'unconfirmed'
  }
  return agents.length ? 'inactive' : row.sidebarStatus
}

function append(index, key, value) {
  if (!key) {
    return
  }
  const group = index.get(key)
  if (group) {
    group.push(value)
  } else {
    index.set(key, [value])
  }
}

export async function indexWorkspacePaths(rows, directories) {
  // Work 创建和直连时已登记真实路径，仅为未直接命中的行解析符号链接。
  const bound = new Set(directories.map((directory) => path.resolve(directory)))
  if (!bound.size) {
    return () => []
  }
  const paths = await Promise.all(
    rows.map(async (row) => {
      const resolved = path.resolve(row.path)
      if (bound.has(resolved)) {
        return resolved
      }
      try {
        return await realpath(resolved)
      } catch {
        // 已卸载或清理的目录无法解析真实路径，保留快照中的路径。
        return resolved
      }
    })
  )
  const byPath = new Map()
  rows.forEach((row, index) => append(byPath, paths[index], row))
  return (directory) => (directory ? (byPath.get(path.resolve(directory)) ?? []) : [])
}

export function workBoardRunning(rows, boundRows) {
  const byId = new Map(rows.map((row) => [row.worktreeId, row]))
  const children = new Map()
  const workers = new Map()
  const panes = new Map()
  const owners = new Map()
  for (const row of rows) {
    append(children, row.parentWorktreeId, row)
    append(children, row.workspaceLineage?.parentWorkspaceKey, row)
    for (const id of row.childWorktreeIds ?? []) {
      const child = byId.get(id)
      if (child) {
        append(children, row.worktreeId, child)
      }
    }
    for (const agent of row.agents ?? []) {
      append(workers, agent.parentPaneKey, agent)
      panes.set(agent.paneKey, agent)
      owners.set(agent, row)
    }
  }

  return (matching, sessions, collectPrompts) => {
    const scope = new Set(matching)
    const agents = new Set()
    let active = false
    let confirmed = scope.size > 0
    for (const row of scope) {
      const status = rowRunningStatus(row)
      if (status === 'working') {
        active = true
      }
      if (!['active', 'inactive', 'done', 'permission', 'failed', 'interrupted'].includes(status)) {
        confirmed = false
      }
      for (const agent of row.agents ?? []) {
        agents.add(agent)
      }
      for (const key of [row.worktreeId, row.workspaceKey ?? workspaceKeyOfRow(row.worktreeId)]) {
        for (const child of children.get(key) ?? []) {
          if (!boundRows.has(child)) {
            scope.add(child)
          }
        }
      }
    }
    // 外部工作区只跟随明确关联的会话及其派发链。
    for (const session of sessions ?? []) {
      if (scope.has(byId.get(session.worktreeId))) {
        continue
      }
      const agent = agentFor(rows, session)
      if (agent) {
        agents.add(agent)
      }
    }
    const prompts = []
    // 跨工作树派发链可以贡献运行状态，提问仅限所属工作树或显式关联会话。
    if (collectPrompts) {
      for (const agent of agents) {
        const parent = panes.get(agent.parentPaneKey)
        if (
          agent.parentPaneKey &&
          parent &&
          !parent.restoredUnconfirmed &&
          running(parent.mainAgent?.state ?? parent.state)
        ) {
          continue
        }
        const prompt = waitingPrompt(agent, owners.get(agent).worktreeId)
        if (prompt) {
          prompts.push(prompt)
        }
      }
    }
    for (const agent of agents) {
      if (active || isAgentRunning(agent)) {
        active = true
        break
      }
      for (const worker of workers.get(agent.paneKey) ?? []) {
        agents.add(worker)
      }
    }
    return {
      workspaceRunning: active || (confirmed ? false : null),
      waitingPrompts: sortedWaitingPrompts(prompts)
    }
  }
}
