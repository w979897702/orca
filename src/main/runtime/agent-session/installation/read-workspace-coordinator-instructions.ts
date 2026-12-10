import type { RuntimeStructuredAgentSessionHostBootstrapContext } from './runtime-structured-agent-session-bootstrap'
import { workspaceCoordinatorInstructions } from '../launch/workspace-coordinator-instructions'
import { resolveStructuredWorkerIdentityForSession } from '../../orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { readWorkspaceRecord } from '../../workspaces/metadata/workspace-activity-records'

export function readWorkspaceCoordinatorInstructions(
  context: Pick<
    RuntimeStructuredAgentSessionHostBootstrapContext,
    'requireStore' | 'getExistingOrchestrationDb'
  >,
  record: Pick<AgentSessionRecord, 'location' | 'sessionId' | 'providerHandleChain'>
) {
  const meta = readWorkspaceRecord<{ coordinatorKey?: string | null }>(context.requireStore(), {
    worktreeId: record.location.workspaceId,
    sshHostId: record.location.executionHostId
  })
  return workspaceCoordinatorInstructions(
    record,
    meta?.coordinatorKey,
    () =>
      !!resolveStructuredWorkerIdentityForSession(
        record.sessionId,
        context.getExistingOrchestrationDb()
      )
  )
}
