import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store/index'
import { selectFileListWorktree } from '@/store/workspaces/selection/known-worktree-selection'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { readRuntimeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import { resolveRuntimePath } from '../../../../../shared/file-access/cross-platform-path'
import { workCoordinatorKey } from '../../../../../shared/work-items/work-coordinator-key'
import { getTabEntryFileOperationContext } from '../create-entry/tab-create-entry-local-path'
import {
  getWorkCoordinatorBinding,
  refreshWorkCoordinatorBinding,
  subscribeWorkCoordinatorBinding
} from './work-coordinator-binding'

export function useWorkCoordinatorBinding(worktreeId: string) {
  const path = useAppStore((s) => selectFileListWorktree(s, worktreeId)?.path)
  const host = useAppStore((s) => getResolvedExecutionHostIdForWorktree(s, worktreeId))
  const binding = useSyncExternalStore(
    useCallback((listener) => subscribeWorkCoordinatorBinding(worktreeId, listener), [worktreeId]),
    () => (host && path ? getWorkCoordinatorBinding(worktreeId, host, path) : null)
  )
  useEffect(() => {
    if (!host || !path) {
      return
    }
    void refreshWorkCoordinatorBinding(worktreeId, host, path, async () => {
      const context = getTabEntryFileOperationContext(useAppStore.getState(), worktreeId, path)
      const relativePath = 'AGENTS.md'
      const file = await readRuntimeFileContent({
        ...context,
        worktreeId,
        relativePath,
        filePath: resolveRuntimePath(path, relativePath)
      })
      return workCoordinatorKey(file.content)
    })
  }, [worktreeId, path, host])
  return binding
}
