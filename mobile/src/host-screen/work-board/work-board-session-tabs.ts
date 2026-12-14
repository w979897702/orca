import { makePaneKey } from '../../../../src/shared/workspace-layout/stable-pane-id'
import { structuredOpenTabs } from '../../session/native-chat/agent-session/mobile-structured-session-open-rpc'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

function listTabs(client: RpcClient, worktreeId: string) {
  return structuredOpenTabs.request(
    client,
    { worktree: 'id:' + worktreeId },
    { failWhenDisconnected: true, timeoutMs: 8000 }
  )
}

export async function hasOpenWorkTabs(client: RpcClient, worktreeId: string) {
  try {
    const reply = await listTabs(client, worktreeId)
    return reply.ok && structuredOpenTabs.interpret(reply).tabs.length > 0
  } catch {
    // 无法确认已有标签页时，沿用打开主控的路径。
    return false
  }
}

export async function terminalCoordinatorPane(
  client: RpcClient,
  target: { worktreeId: string; sessionId: string },
  current: () => boolean
) {
  const reply = await listTabs(client, target.worktreeId)
  if (!current()) {
    return null
  }
  if (!reply.ok) {
    throw new Error(reply.error.message)
  }
  const tab = structuredOpenTabs
    .interpret(reply)
    .tabs.find(
      (row) =>
        row.type === 'terminal' &&
        (row.parentTabId ?? row.id) === target.sessionId &&
        typeof row.leafId === 'string'
    )
  return typeof tab?.leafId === 'string' ? makePaneKey(target.sessionId, tab.leafId) : null
}
