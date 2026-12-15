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
    const at =
      Math.max(
        live?.evidenceObservedAt ?? live?.updatedAt ?? 0,
        recordTimes?.get(session.worktreeId)?.get(session.sessionId) ?? 0,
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
