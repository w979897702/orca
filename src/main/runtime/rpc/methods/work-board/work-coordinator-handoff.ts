import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import * as z from 'zod'
import { isPathInsideOrEqual } from '#shared/file-access/cross-platform-path'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import {
  mobileStageWorkItem,
  mobileWorkBoardItem,
  mobileWorkflowStages,
  workUnreadTarget
} from '#shared/work-items/mobile-work-board'
import type { WorkCoordinatorHandoff, WorkStageSet } from '#shared/work-items/work-board-params'
import { workSessionKey } from '#shared/work-items/work-board-session'
import { visibleWorkStages } from '#shared/work-items/workflow-stages'
import {
  assertWorkStagePreset,
  assertWorkStageRequirements
} from '../../../../work-board/work-stage-guard'
import { isPersonRpcCaller } from '../../callers/rpc-caller-identity'
import type { RpcContext } from '../../core'
import { requireInstalledStructuredHost } from '../structured-sessions/creation/structured-agent-session-gate'
import { openCoordinator, workBoardCall } from './host-work-board'
import { sendWorkInstruction } from './send-work-instruction'

const workDetail = lazyZodSchema(() =>
  z.object({
    item: mobileStageWorkItem
      .extend({
        ...workUnreadTarget.shape,
        orcaCoordinator: z.string().nullish(),
        version: z.number()
      })
      .loose(),
    workspace: z.object({ id: z.string(), workspacePath: z.string() }).nullable()
  })
)

async function readWork(c: RpcContext, id: string) {
  return workDetail.parse(await workBoardCall(c, 'get', id))
}

function isCaller(c: RpcContext, key: string | null | undefined) {
  const caller = c.orchestrationCaller
  return (
    !!caller?.orcaSessionId &&
    (key === `orca:chat:${caller.orcaSessionId}` || key === `orca:chat:${caller.sessionId}`)
  )
}

async function callerBelongsToWork(
  c: RpcContext,
  { item, workspace }: z.infer<typeof workDetail>,
  cwd?: string
) {
  const caller = c.orchestrationCaller
  // 建单会记录来源 threadIds，不能据此认领。已验证的聊天会话也不能靠 cd 冒充其他 Work。
  if (caller) {
    return (
      caller.kind !== 'peer' &&
      (isCaller(c, item.orcaCoordinator) ||
        item.orcaSessions?.some((session) => isCaller(c, workSessionKey(session))) ||
        (item.workspaceBinding === 'exclusive' &&
          item.orcaWorktreeIds?.includes(caller.workspaceId)))
    )
  }
  if (
    c.caller?.kind === 'local-cli' &&
    item.workspaceBinding === 'exclusive' &&
    workspace &&
    cwd &&
    isAbsolute(cwd)
  ) {
    const directory = await realpath(cwd)
    return isPathInsideOrEqual(workspace.workspacePath, directory)
  }
  return false
}

export async function runWorkStage(p: z.infer<typeof WorkStageSet>, c: RpcContext) {
  if (!isPersonRpcCaller(c) || c.orchestrationCaller) {
    const detail = await readWork(c, p.id)
    if (!(await callerBelongsToWork(c, detail, p.cwd))) {
      const { identifier } = detail.item
      throw new Error(
        `当前会话或目录不属于 ${identifier}，请改用 orca work handoff ${identifier} --stage ${p.stage} --prompt "<交接简报>"`
      )
    }
  }
  return workBoardCall(c, 'environments.startStage', p.id, p)
}

async function readBoundWork(c: RpcContext, id: string, key: string) {
  const { item, workspace } = await readWork(c, id)
  if (!workspace || item.orcaCoordinator !== key || ['done', 'canceled'].includes(item.status)) {
    throw new Error('此 Work 或主控已变化，请刷新任务中心')
  }
  return { item, workspace }
}

export async function handoffWork(p: z.infer<typeof WorkCoordinatorHandoff>, c: RpcContext) {
  const { prompt, stage } = p
  const deliver = !!(prompt || stage)
  const { item: before } = await readWork(c, p.id)
  const { id } = before
  if (stage) {
    assertWorkStagePreset(before.workflowPreset)
    assertWorkStageRequirements(before, stage)
    if (!visibleWorkStages(before).includes(stage)) {
      throw new Error('当前工作项不适用此阶段')
    }
  }
  const rejectSelf = (key: string | null | undefined) => {
    if (deliver && isCaller(c, key)) {
      throw new Error('当前会话已是该 Work 主控，无需自我交接')
    }
  }
  rejectSelf(before.orcaCoordinator)
  const { key, session } = z
    .object({ key: z.string(), session: mobileWorkBoardItem.shape.coordinator.unwrap() })
    .parse(await openCoordinator({ id, presentation: 'background' }, c))
  rejectSelf(key)
  const { sessionId } = session
  const bound = await readBoundWork(c, id, key)
  const { workspace } = bound
  let { item } = bound
  if (item.status !== 'in_progress') {
    await workBoardCall(
      c,
      'update',
      id,
      { status: 'in_progress', ifVersion: item.version },
      { actorType: 'system' }
    )
    item = (await readBoundWork(c, id, key)).item
  }
  const receipt = { workspaceId: workspace.id, workspacePath: workspace.workspacePath, sessionId }
  if (!deliver) {
    return { ...receipt, item, delivered: false }
  }
  if (session.kind !== 'chat') {
    throw new Error('请为此 Work 选择原生聊天主控')
  }
  const host = await requireInstalledStructuredHost(c, sessionId)
  const record = (await c.runtime.openAgentSessionRecordStore()).getConversation(sessionId)
  if (!record || record.location.workspaceId !== session.worktreeId) {
    throw new Error('此 Work 主控已变化，请刷新任务中心')
  }
  const source = c.orchestrationCaller?.orcaSessionId
  const brief = prompt
    ? `外部会话交接上下文（${item.identifier} · ${item.title}）\n来源：${source ? `orca_session_id:${source}` : 'Orca CLI'}\n\n${prompt}`
    : ''
  let instruction = brief
  let rollback: (() => Promise<unknown>) | undefined
  if (stage) {
    const previousStatus = item.workflowStages[stage]?.status ?? 'idle'
    const started = z
      .object({ stageInstruction: z.string().min(1), workflowStages: mobileWorkflowStages })
      .parse(
        await workBoardCall(c, 'environments.startStage', id, {
          stage,
          status: 'in_progress',
          incrementRunCount: true,
          ifStageUpdatedAt: before.workflowStages[stage]?.updatedAt ?? null
        })
      )
    instruction = brief
      ? `${brief}\n\n---\n\n阶段指令\n${started.stageInstruction}`
      : started.stageInstruction
    rollback = () =>
      workBoardCall(c, 'workItems.setStage', id, {
        stage,
        status: previousStatus,
        ifStageUpdatedAt: started.workflowStages[stage].updatedAt
      })
    // 领取 tracking 仓可能耗时，投递前再确认目标主控和本轮阶段仍有效。
    try {
      item = (await readBoundWork(c, id, key)).item
    } catch (error) {
      await rollback()
      throw error
    }
    if (item.workflowStages[stage]?.updatedAt !== started.workflowStages[stage].updatedAt) {
      throw new Error('阶段状态已变化，请刷新后重试')
    }
  }
  const result = await sendWorkInstruction(c, host, sessionId, record.currentFence, instruction)
  if (result.outcome === 'unconfirmed') {
    throw new Error('交接投递结果未知，请先查看此 Work 的主控对话')
  }
  if (result.outcome === 'sendFailed') {
    await rollback?.()
    throw new Error(result.reason || 'Work 交接发送失败')
  }
  return {
    ...receipt,
    item,
    delivered: true,
    ...(stage && { stage })
  }
}
