import * as z from 'zod'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { OrcaSessionId } from '../../../../../shared/agent-session/identity/orca-session-address'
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
export function workActor(
  context: RpcContext
): { actorType: 'user' } | { actorType: 'agent'; threadId: OrcaSessionId } {
  const threadId = context.orchestrationCaller?.orcaSessionId
  return threadId ? { threadId, actorType: 'agent' } : { actorType: 'user' }
}
export function workBoardCall(context: RpcContext, operation: string, ...args: unknown[]) {
  return callWorkBoardWorker(context.runtime, getCanonicalUserDataPath(), operation, args)
}
export async function createWork(p: z.infer<typeof WorkCreate>, context: RpcContext) {
  return workBoardCall(
    context,
    p.directDirectory?.trim() ? 'createDirectWork' : 'workItems.createItem',
    { ...p, groupName: p.group },
    workActor(context)
  )
}
export async function openCoordinator(
  p: z.infer<typeof WorkCoordinator> & { reviewCompletedWork?: boolean },
  context: RpcContext
) {
  return launchWithWorkBoardWorker(
    context.runtime,
    getCanonicalUserDataPath(),
    p.id,
    p.selected,
    async (worktree, { agent, ...options }) => {
      const { listInstalledWorkspaceAgents } = await import('../preflight/installed-agents')
      const { agents, settings } = installedAgents.parse(
        await listInstalledWorkspaceAgents(context.runtime, {
          worktreeId: worktree.slice(3),
          worktreeHostId: 'local'
        })
      )
      if (
        !isTuiAgent(agent) ||
        !agents.includes(agent) ||
        settings?.disabledTuiAgents?.includes(agent)
      ) {
        throw new Error(`当前工作区未启用主控 agent：${agent}`)
      }
      const { launchAgentOnHost } = await import('../agent-launch/agent-launch')
      return launchAgentOnHost(
        {
          agent,
          ...(Object.keys(options).length && { sessionOptions: options }),
          target: { kind: 'existing', worktree },
          surface: 'chat',
          presentation: p.presentation
        },
        context
      )
    },
    p.reviewCompletedWork
  )
}
