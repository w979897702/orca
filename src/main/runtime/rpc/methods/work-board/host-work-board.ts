import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { RpcContext } from '../../core'
import type {
  WorkCoordinator,
  WorkCreate
} from '../../../../../shared/work-items/work-board-params'
import { getCanonicalUserDataPath } from '../../../../persistence/loading-store/user-data-path'
import {
  callWorkBoardWorker,
  launchWithWorkBoardWorker
} from '../../../../work-board/work-board-worker-client'

const installedAgents = lazyZodSchema(() =>
  z.object({
    agents: z.array(z.string()),
    settings: z.object({ disabledTuiAgents: z.array(z.string()).optional() }).nullish()
  })
)
export function workActor(context: RpcContext) {
  const threadId = context.orchestrationCaller?.orcaSessionId
  return threadId ? { threadId, actorType: 'agent' } : { actorType: 'user' }
}
export function workBoardCall(context: RpcContext, operation: string, ...args: unknown[]) {
  return callWorkBoardWorker(context.runtime, getCanonicalUserDataPath(), operation, args)
}
export async function createWork(p: z.infer<typeof WorkCreate>, context: RpcContext) {
  return workBoardCall(
    context,
    'workItems.createItem',
    { ...p, groupName: p.group },
    workActor(context)
  )
}
export async function openCoordinator(p: z.infer<typeof WorkCoordinator>, context: RpcContext) {
  return launchWithWorkBoardWorker(
    context.runtime,
    getCanonicalUserDataPath(),
    p.id,
    p.selected,
    async (worktree: string) => {
      const { listInstalledWorkspaceAgents } = await import('../preflight/installed-agents')
      const { agents, settings } = installedAgents.parse(
        await listInstalledWorkspaceAgents(context.runtime, {
          worktreeId: worktree.slice(3),
          worktreeHostId: 'local'
        })
      )
      if (!agents.includes('antigravity') || settings?.disabledTuiAgents?.includes('antigravity')) {
        throw new Error('当前工作区未启用 Gemini 主控，请在 Orca 中启用 Antigravity')
      }
      const { launchAgentOnHost } = await import('../agent-launch/agent-launch')
      return launchAgentOnHost(
        {
          agent: 'antigravity',
          target: { kind: 'existing', worktree },
          surface: 'chat',
          presentation: p.presentation
        },
        context
      )
    }
  )
}
