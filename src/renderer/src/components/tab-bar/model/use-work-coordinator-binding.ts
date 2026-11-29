import { useEffect, useState } from 'react'
import { useAppStore } from '@/store/index'
import { selectFileListWorktree } from '@/store/workspaces/selection/known-worktree-selection'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { readRuntimeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import { resolveRuntimePath } from '../../../../../shared/file-access/cross-platform-path'
import { workCoordinatorKey } from '../../../../../shared/work-items/work-coordinator-key'
import { getTabEntryFileOperationContext } from '../create-entry/tab-create-entry-local-path'
import { registerCoordinator, type CoordinatorBinding } from './work-coordinator-binding'

export function useWorkCoordinatorBinding(worktreeId: string) {
  const path = useAppStore((s) => selectFileListWorktree(s, worktreeId)?.path)
  const host = useAppStore((s) => getResolvedExecutionHostIdForWorktree(s, worktreeId))
  const [result, setResult] = useState<{
    worktreeId: string
    path: string
    binding: CoordinatorBinding
  } | null>(null)
  useEffect(() => {
    if (!host || !path) {
      return
    }
    let current = true
    let unregister: (() => void) | undefined
    async function load(path: string, owner: CoordinatorBinding['host']) {
      const context = getTabEntryFileOperationContext(useAppStore.getState(), worktreeId, path)
      const relativePath = 'AGENTS.md'
      const file = await readRuntimeFileContent({
        ...context,
        worktreeId,
        relativePath,
        filePath: resolveRuntimePath(path, relativePath)
      })
      const key = workCoordinatorKey(file.content)
      if (!current) {
        return
      }
      if (!key) {
        setResult(null)
        return
      }
      const binding = { key, host: owner }
      unregister = registerCoordinator(worktreeId, binding)
      setResult({ worktreeId, path, binding })
    }
    // 普通工作区可以没有 AGENTS.md，标签栏照常使用。
    void load(path, host).catch(() => {
      if (current) {
        setResult(null)
      }
    })
    return () => {
      current = false
      unregister?.()
    }
  }, [worktreeId, path, host])
  return result?.worktreeId === worktreeId && result.path === path && result.binding.host === host
    ? result.binding
    : null
}
