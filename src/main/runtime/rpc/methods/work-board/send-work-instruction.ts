import { randomUUID } from 'node:crypto'
import { agentSessionRefusalOperationState } from '../../../../../shared/agent-session/failures/agent-session-refusal-retry'
import { sendStructuredAgentSessionForClient } from '../structured-sessions/conversation/structured-agent-session-send-compatibility'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createStructuredAgentSessionOperationId } from '../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { RpcContext } from '../../core'
import type { requireInstalledStructuredHost } from '../structured-sessions/creation/structured-agent-session-gate'

export async function sendWorkInstruction(
  c: RpcContext,
  host: Awaited<ReturnType<typeof requireInstalledStructuredHost>>,
  sessionId: string,
  fence: Parameters<typeof structuredAgentSessionMessageSendMutation>[0]['expectedRuntimeFence'],
  instruction: string
) {
  const operation = createStructuredAgentSessionOperationId(randomUUID)
  const mutation = structuredAgentSessionMessageSendMutation({
    sessionId: sessionId,
    clientOperationId: operation,
    expectedRuntimeFence: fence,
    delivery: 'queue-if-active',
    body: structuredAgentSessionSendBody(instruction, [])
  })
  let refusal: string
  try {
    const result = await sendStructuredAgentSessionForClient(mutation, c)
    if (result.ok) {
      return { outcome: 'recorded' } as const
    }
    if (agentSessionRefusalOperationState(result.refusal.code) === 'unknown') {
      return { outcome: 'unconfirmed' } as const
    }
    refusal = result.refusal.message
  } catch {
    // 断线或回执异常时查发送记录，避免重复执行或撤回已投递的阶段。
    const answer = await host.sendAnswer(sessionId, operation).catch(() => null)
    if (answer?.kind === 'waiting' || answer?.kind === 'accepted') {
      return { outcome: 'recorded' } as const
    }
    if (answer?.kind !== 'refused' && answer?.kind !== 'rejected') {
      return { outcome: 'unconfirmed' } as const
    }
    refusal = ''
  }
  return { outcome: 'sendFailed', reason: refusal } as const
}
