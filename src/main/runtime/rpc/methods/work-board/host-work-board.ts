import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { RpcContext } from '../../core'
import type {
  WorkCoordinator,
  WorkCreate
} from '../../../../../shared/work-items/work-board-params'
import { getCanonicalUserDataPath } from '../../../../persistence/loading-store/user-data-path'
import type { openWorkBoard } from '../../../../work-board/work-board-service.mjs'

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
const boards = new WeakMap<RpcContext['runtime'], ReturnType<typeof openWorkBoard>>()
export function boardFor({ runtime }: RpcContext) {
  let board = boards.get(runtime)
  if (!board) {
    board = import('../../../../work-board/work-board-service.mjs')
      .then(({ openWorkBoard }) => openWorkBoard(getCanonicalUserDataPath(), runtime, undefined))
      .catch((error: unknown) => {
        boards.delete(runtime)
        throw error
      })
    boards.set(runtime, board)
  }
  return board
}
export async function createWork(p: z.infer<typeof WorkCreate>, context: RpcContext) {
  return (await boardFor(context)).workItems.createItem(
    { ...p, groupName: p.group },
    workActor(context)
  )
}
export async function openCoordinator(p: z.infer<typeof WorkCoordinator>, context: RpcContext) {
  return (await boardFor(context)).openCoordinator(p.id, p.selected, async (worktree: string) => {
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
      { agent: 'antigravity', target: { kind: 'existing', worktree }, surface: 'chat' },
      context
    )
  })
}
