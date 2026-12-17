import type { ReviewWindow } from '../../../../../shared/work-items/data-review'
import * as z from 'zod'
import type { RpcContext } from '../../core'
import { mobileWorkBoardItem } from '../../../../../shared/work-items/mobile-work-board'
import { getCanonicalUserDataPath } from '../../../../persistence/loading-store/user-data-path'
import { auditWithWorkBoardWorker } from '../../../../work-board/work-board-worker-client'
import { requireInstalledStructuredHost } from '../structured-sessions/creation/structured-agent-session-gate'
import { openCoordinator, workActor, workBoardCall } from './host-work-board'
import { sendWorkInstruction } from './send-work-instruction'

export function runFactAudit(input: { version: string }, c: RpcContext) {
  return runInstruction('runFactAudit', input, c)
}

export function runPreReviewRegression(input: { version: string }, c: RpcContext) {
  return runInstruction('runPreReviewRegression', input, c)
}

export function runDataReview(
  input: { version?: string; window?: ReviewWindow; workId?: string },
  c: RpcContext
) {
  return runInstruction('runDataReview', input, c)
}

function runInstruction(
  operation: 'runFactAudit' | 'runDataReview' | 'runPreReviewRegression',
  input: Parameters<typeof runDataReview>[0],
  c: RpcContext
) {
  return auditWithWorkBoardWorker(
    c.runtime,
    getCanonicalUserDataPath(),
    operation,
    input,
    workActor(c),
    async (id, instruction) => {
      const { key, session } = z
        .object({
          key: z.string(),
          session: mobileWorkBoardItem.shape.coordinator.unwrap().extend({ title: z.string() })
        })
        .parse(
          await openCoordinator(
            {
              id,
              presentation: 'background',
              reviewCompletedWork: operation === 'runDataReview' && !!input.workId
            },
            c
          )
        )
      if (session.kind !== 'chat') {
        throw new Error('请为此 Work 选择原生聊天主控')
      }
      const { item } = z
        .object({ item: z.object({ orcaCoordinator: z.string().nullable() }) })
        .parse(await workBoardCall(c, 'get', id))
      const host = await requireInstalledStructuredHost(c, session.sessionId)
      const record = (await c.runtime.openAgentSessionRecordStore()).getConversation(
        session.sessionId
      )
      if (
        item.orcaCoordinator !== key ||
        !record ||
        record.location.workspaceId !== session.worktreeId
      ) {
        throw new Error('此 Work 主控已变化，请刷新任务中心')
      }
      const result = await sendWorkInstruction(
        c,
        host,
        session.sessionId,
        record.currentFence,
        instruction
      )
      if (result.outcome === 'unconfirmed') {
        throw new Error('指令投递结果未知，请先查看此 Work 的主控对话')
      }
      if (result.outcome === 'sendFailed') {
        throw new Error(result.reason || 'Work 指令发送失败')
      }
      return session
    }
  )
}
