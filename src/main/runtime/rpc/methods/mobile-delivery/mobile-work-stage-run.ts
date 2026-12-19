import { buildDocWatchReviewInstruction } from '../../../../../shared/work-items/doc-watch-instruction'
import { notifyWorkBoardResources } from '../work-board/work-board-resource-methods'
import {
  acknowledgeReviewedDocs,
  workDocUpdates,
  docWatchSnapshot
} from '../../../../../shared/work-items/doc-watch'
import { sendWorkInstruction } from '../work-board/send-work-instruction'
import { buildPrActionInstruction, workPrStatus } from '../../../../../shared/work-items/pr-status'
import * as z from 'zod'
import type { RpcContext } from '../../core'
import { openCoordinator, workBoardCall } from '../work-board/host-work-board'
import { requireInstalledStructuredHost } from '../structured-sessions/creation/structured-agent-session-gate'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  mobileWorkBoardSnapshot,
  mobileWorkBoardItem,
  mobileWorkflowStages
} from '../../../../../shared/work-items/mobile-work-board'
import { workflowPresets } from '../../../../../shared/work-items/workflow-preset'
import type { MobileWorkStageRun } from '../../../../../shared/work-items/work-board-params'

const stageItem = lazyZodSchema(() =>
  z.object({
    stageInstruction: z.string(),
    workflowStages: mobileWorkflowStages
  })
)

export async function runMobileWorkStage(p: z.infer<typeof MobileWorkStageRun>, c: RpcContext) {
  const { key, session } = z
    .object({ key: z.string(), session: mobileWorkBoardItem.shape.coordinator.unwrap() })
    .parse(await openCoordinator({ id: p.id, presentation: 'background' }, c))
  if (session.kind !== 'chat') {
    return { outcome: 'chatRequired' }
  }
  const { item, workspace } = z
    .object({
      item: z.object({
        id: z.string(),
        title: z.string(),
        workflowPreset: z.enum(workflowPresets),
        identifier: z.string(),
        status: mobileWorkBoardItem.shape.status,
        deliverySummary: mobileWorkBoardItem.shape.deliverySummary,
        orcaCoordinator: z.string().nullable(),
        workflowStages: mobileWorkflowStages
      }),
      workspace: z
        .object({
          branchName: z.string().optional(),
          agentsError: z.string().nullish(),
          workspaceAvailable: z.boolean().optional(),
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
  let updates: ReturnType<typeof workDocUpdates> | undefined
  let instruction: string
  let rollback: (() => Promise<unknown>) | undefined
  if ('prUrl' in p) {
    const statuses = mobileWorkBoardSnapshot.shape.prStatuses
      .unwrap()
      .parse(await workBoardCall(c, 'pr.get'))
    const pr = workPrStatus(p.prUrl, statuses)
    if (
      !pr ||
      pr.error ||
      !item.deliverySummary?.prUrls?.includes(p.prUrl) ||
      ['done', 'canceled'].includes(item.status) ||
      pr.state !== 'OPEN' ||
      (p.action === 'fix_ci' ? pr.ciState !== 'failing' : pr.reviewState !== 'changes_requested')
    ) {
      return { outcome: 'sendFailed', reason: 'PR 状态已变化，请刷新任务中心。' }
    }
    instruction = buildPrActionInstruction(item, pr, p.action)
  } else if ('action' in p && p.action === 'review_docs') {
    updates = workDocUpdates(item, docWatchSnapshot.parse(await workBoardCall(c, 'docWatch.get')))
    if (!updates.length) {
      return { outcome: 'sendFailed', reason: '资料状态已变化，请刷新任务中心。' }
    }
    instruction = buildDocWatchReviewInstruction(
      item,
      workspace?.repositories.map((r) => r.name) ?? [],
      updates
    )
  } else {
    const stage = p.stage
    const started = stageItem.parse(
      await workBoardCall(c, 'environments.startStage', p.id, {
        ...p,
        stage,
        status: 'in_progress',
        incrementRunCount: true
      })
    )
    instruction = started.stageInstruction
    rollback = () =>
      workBoardCall(c, 'workItems.setStage', p.id, {
        stage,
        status: item.workflowStages[stage]?.status ?? 'idle',
        ifStageUpdatedAt: started.workflowStages[stage].updatedAt
      })
  }
  const result = await sendWorkInstruction(
    c,
    host,
    session.sessionId,
    record.currentFence,
    instruction
  )
  if (result.outcome === 'sendFailed') {
    await rollback?.()
  }
  if (result.outcome !== 'recorded') {
    return result
  }
  if (!updates) {
    return { ...result, session }
  }
  const ackResult = z.object({ stale: z.boolean(), snapshot: docWatchSnapshot })
  const sync = await acknowledgeReviewedDocs(updates, async (params) =>
    ackResult.parse(await workBoardCall(c, 'docWatch.ack', params))
  )
  if (!sync.docWatch) {
    try {
      sync.docWatch = docWatchSnapshot.parse(await workBoardCall(c, 'docWatch.get'))
    } catch (error) {
      console.warn('[work-board] 核对指令已发送，读取资料状态失败', error)
    }
  }
  // 发起端使用回执刷新，避免订阅抢先移除正在跳转的卡片。
  notifyWorkBoardResources(c, c.connectionId)
  return { ...result, session, ...sync }
}
