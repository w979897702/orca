import { randomUUID } from 'node:crypto'
import { agentSessionRefusalOperationState } from '../../../../../shared/agent-session/failures/agent-session-refusal-retry'
import * as z from 'zod'
import type { RpcContext } from '../../core'
import { openCoordinator, workBoardCall } from '../work-board/host-work-board'
import { sendStructuredAgentSessionForClient } from '../structured-sessions/conversation/structured-agent-session-send-compatibility'
import { requireInstalledStructuredHost } from '../structured-sessions/creation/structured-agent-session-gate'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createStructuredAgentSessionOperationId } from '../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  mobileWorkBoardItem,
  mobileWorkflowStages
} from '../../../../../shared/work-items/mobile-work-board'
import { crossReviewModes, workflowPresets } from '../../../../../shared/work-items/workflow-preset'
import {
  workflowStageIds,
  workflowStageInstruction
} from '../../../../../shared/work-items/workflow-stages'
import type { MobileWorkStageRun } from '../../../../../shared/work-items/work-board-params'

const stageId = lazyZodSchema(() =>
  z.enum([...workflowStageIds.standard, ...workflowStageIds.quick_fix])
)
const stageItem = lazyZodSchema(() =>
  z.object({
    identifier: z.string(),
    title: z.string(),
    description: z.string(),
    workflowPreset: z.enum(workflowPresets),
    crossReviewMode: z.enum(crossReviewModes),
    autoPilotUntil: stageId.nullish(),
    workflowStages: mobileWorkflowStages
  })
)

export async function runMobileWorkStage(p: z.infer<typeof MobileWorkStageRun>, c: RpcContext) {
  const stage = stageId.parse(p.stage)
  const { key, session } = z
    .object({ key: z.string(), session: mobileWorkBoardItem.shape.coordinator.unwrap() })
    .parse(await openCoordinator({ id: p.id, presentation: 'background' }, c))
  if (session.kind !== 'chat') {
    return { outcome: 'chatRequired' }
  }
  const { item, workspace } = z
    .object({
      item: z.object({
        orcaCoordinator: z.string().nullable(),
        workflowStages: mobileWorkflowStages
      }),
      workspace: z
        .object({
          hasMediaPrep: z.boolean().optional(),
          repositories: z.array(z.object({ name: z.string() })),
          resources: z.array(z.object({ name: z.string(), url: z.string() })).optional()
        })
        .nullable()
    })
    .parse(await workBoardCall(c, 'get', p.id))
  if (item.orcaCoordinator !== key) {
    return { outcome: 'coordinatorChanged' }
  }
  const host = await requireInstalledStructuredHost(c, session.sessionId)
  const record = (await c.runtime.openAgentSessionRecordStore()).getConversation(session.sessionId)
  if (!record || record.location.workspaceId !== session.worktreeId) {
    return { outcome: 'coordinatorChanged' }
  }
  const started = stageItem.parse(
    await workBoardCall(c, 'workItems.setStage', p.id, {
      ...p,
      stage,
      status: 'in_progress',
      incrementRunCount: true
    })
  )
  const operation = createStructuredAgentSessionOperationId(randomUUID)
  const mutation = structuredAgentSessionMessageSendMutation({
    sessionId: session.sessionId,
    clientOperationId: operation,
    expectedRuntimeFence: record.currentFence,
    delivery: 'queue-if-active',
    body: structuredAgentSessionSendBody(workflowStageInstruction(started, stage, workspace), [])
  })
  let refusal: string
  try {
    const result = await sendStructuredAgentSessionForClient(mutation, c)
    if (result.ok) {
      return { outcome: 'recorded', session }
    }
    if (agentSessionRefusalOperationState(result.refusal.code) === 'unknown') {
      return { outcome: 'unconfirmed' }
    }
    refusal = result.refusal.message
  } catch {
    // 断线或回执异常时查发送记录，避免重复执行或撤回已投递的阶段。
    const answer = await host.sendAnswer(session.sessionId, operation).catch(() => null)
    if (answer?.kind === 'waiting' || answer?.kind === 'accepted') {
      return { outcome: 'recorded', session }
    }
    if (answer?.kind !== 'refused' && answer?.kind !== 'rejected') {
      return { outcome: 'unconfirmed' }
    }
    refusal = ''
  }
  await workBoardCall(c, 'workItems.setStage', p.id, {
    stage,
    status: item.workflowStages[stage]?.status ?? 'idle',
    ifStageUpdatedAt: started.workflowStages[stage].updatedAt
  })
  return { outcome: 'sendFailed', reason: refusal }
}
