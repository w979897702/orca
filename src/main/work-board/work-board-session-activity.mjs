import { redactString } from '../../shared/observability/redactor.ts'
import { agentMainAgentVerdict } from '../../shared/agent-status/lifecycle/agent-main-agent-verdict.ts'
import { compareWaitingPrompts } from '../../shared/work-items/work-board-session.ts'

function safeLine(value) {
  const text = value?.trim()
  if (
    !text ||
    text.length > 4096 ||
    redactString(text) !== text ||
    /https?:\/\/|密码|口令|密钥|令牌|验证码|凭据|pass(word|code|phrase)|secret|token|cookie|api[_ -]?key|authorization|bearer|\botp\b|\bpin\b|\d{4,}|[a-z\d_+/=-]{28}/i.test(
      text
    )
  ) {
    return
  }
  const line = text.replace(/\s+/g, ' ').split(/(?<=[？?。!！])/, 1)[0]
  return line.length > 100 ? `${line.slice(0, 99)}…` : line
}

export async function restartPromptsByAgent(host, owners) {
  const interrupted = new Map()
  for (const [agent, row] of owners) {
    const tab = agent.paneKey?.split(':')[0]
    if (
      agent.restoredUnconfirmed ||
      agent.state !== 'done' ||
      !tab?.startsWith('structured-agent-session-')
    ) {
      continue
    }
    // 只有单会话旧快照可用工作区汇总状态代替会话自身的中断标记。
    if (
      ['cancellation', 'interruption', 'superseded'].includes(agentMainAgentVerdict(agent)) ||
      (!agent.mainAgent &&
        agent.interrupted == null &&
        row.agents.length === 1 &&
        row.sidebarStatus === 'interrupted')
    ) {
      interrupted.set(tab, { agent, worktreeId: row.worktreeId })
    }
  }
  const prompts = new Map()
  if (!interrupted.size) {
    return prompts
  }
  try {
    for (const prompt of (await host?.listRestartPrompts?.()) ?? []) {
      const match = interrupted.get(`structured-agent-session-${prompt.sessionId}`)
      if (match?.worktreeId === prompt.workspaceId) {
        prompts.set(match.agent, prompt)
      }
    }
  } catch (error) {
    console.warn('任务中心无法读取重启前的待回复问题', error)
  }
  return prompts
}

export function waitingPrompt(agent, worktreeId, restart) {
  const state = restart?.state ?? agent.mainAgent?.state ?? agent.state
  if (agent.restoredUnconfirmed || (state !== 'waiting' && state !== 'blocked') || !agent.paneKey) {
    return
  }
  const tab = agent.paneKey.split(':')[0]
  const prefix = 'structured-agent-session-'
  const chat = tab.startsWith(prefix)
  const sessionId = chat ? tab.slice(prefix.length) : tab
  if (!sessionId) {
    return
  }
  const toolName = restart ? undefined : safeLine(agent.toolName)
  const updatedAt = restart?.recordedAt ?? agent.updatedAt
  return {
    worktreeId,
    kind: chat ? 'chat' : 'terminal',
    sessionId,
    paneKey: agent.paneKey,
    state,
    title:
      safeLine(agent.conversationName) || safeLine(agent.displayName) || safeLine(agent.taskTitle),
    summary: restart
      ? safeLine(restart.label)
      : safeLine(agent.lastAssistantMessage) || safeLine(agent.prompt) || toolName,
    toolName,
    updatedAt: Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : undefined
  }
}

export function sortedWaitingPrompts(prompts) {
  const seen = new Set()
  return prompts.sort(compareWaitingPrompts).filter(({ paneKey }) => {
    if (seen.has(paneKey)) {
      return false
    }
    seen.add(paneKey)
    return true
  })
}

export function agentFor(rows, session) {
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
export async function addSessionTimes(host, rows, sessions) {
  const chats = sessions.filter((session) => session.kind === 'chat')
  const recordTimes = chats.length ? await host.getChatActivityTimes?.(chats) : undefined
  for (const session of sessions) {
    const live = agentFor(rows, session)
    const record = recordTimes?.get(session.worktreeId)?.get(session.sessionId)
    const agent = live?.agentType ?? record?.agent
    if (agent) {
      session.agent = agent
    }
    const at =
      Math.max(
        live?.evidenceObservedAt ?? live?.updatedAt ?? 0,
        typeof record === 'number' ? record : (record?.at ?? 0),
        Date.parse(session.updatedAt) || 0
      ) || Date.parse(session.createdAt)
    if (at) {
      session.updatedAt = new Date(at).toISOString()
    }
  }
}

export function latestAgentSummary(coordinator, relatedAgents) {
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
    const state = agent.mainAgent?.state ?? agent.state
    if (state === 'waiting' || state === 'blocked') {
      const summary = safeLine(agent.lastAssistantMessage)
      if (summary) {
        return summary
      }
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
