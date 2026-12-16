import type { StructuredAgentSessionHostDeps } from '../native-chat/agent-session-wire/host/structured-agent-session-host-types'

export type ArchivedTarget = { workspaces: string[]; tree: string }
type Wait = ArchivedTarget & { resume: () => void }
const parked = new Set<Wait>()
let recoveryGeneration = 0

export function onArchiveRecovery(target: ArchivedTarget, resume: () => void) {
  const wait = { ...target, resume }
  parked.add(wait)
  return () => parked.delete(wait)
}

export function retryArchivedSessions(change: { workspace: string } | { repo?: string }) {
  recoveryGeneration++
  for (const wait of parked) {
    if (
      'workspace' in change
        ? !wait.workspaces.includes(change.workspace)
        : change.repo &&
          !wait.tree.startsWith(`${change.repo}::`) &&
          !wait.tree.startsWith('folder:')
    ) {
      continue
    }
    parked.delete(wait)
    wait.resume()
  }
}

// 仅在本机目录已能回答查询且精确选择器缺失时读取 Work 归属。未打开过任务中心时不能创建数据库。
export async function archivedSessionTarget(
  deps: Pick<
    StructuredAgentSessionHostDeps,
    'store' | 'resolveWorkspacePath' | 'readArchivedWorkspaces'
  >,
  sessionId: string
): Promise<ArchivedTarget | null> {
  const generation = recoveryGeneration
  const record = deps.store.getRecord(sessionId)
  if (!record || record.launchDirectory !== undefined || !deps.resolveWorkspacePath) {
    return null
  }
  const { executionHostId, wslDistro, workspaceId: tree } = record.location
  if (executionHostId !== 'local' || wslDistro !== null) {
    return null
  }
  try {
    await deps.resolveWorkspacePath(tree)
    return null
  } catch (error) {
    if (!(error instanceof Error && error.message === 'selector_not_found')) {
      return null
    }
  }
  try {
    const workspaces = await deps.readArchivedWorkspaces?.(sessionId, tree)
    // 读库期间可能已经恢复或换绑，不能错过唤醒后再挂起。
    const current = deps.store.getRecord(sessionId)
    if (
      !workspaces?.length ||
      generation !== recoveryGeneration ||
      !current ||
      current.launchDirectory !== undefined ||
      current.location.workspaceId !== tree ||
      current.location.executionHostId !== executionHostId ||
      current.location.wslDistro !== null
    ) {
      return null
    }
    return { tree, workspaces }
  } catch {
    // 数据库不存在、繁忙或尚未初始化时，沿用正常的瞬时失败重试。
    return null
  }
}
