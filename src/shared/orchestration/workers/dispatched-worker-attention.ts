import type { AgentStatusOrchestrationContext } from '../../agent-status/contracts/agent-status-types'

export function isCoordinatorOnlyNews(
  orchestration: AgentStatusOrchestrationContext | undefined
): boolean {
  return Boolean(orchestration?.parentPaneKey || orchestration?.parentTerminalHandle)
}
