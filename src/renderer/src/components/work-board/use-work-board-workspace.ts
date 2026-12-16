import type { AppState } from '@/store/types'
import type { SessionFocusRequest } from '@/work-first/work-navigation'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useLayoutEffect, useState } from 'react'
import { registerBrowserWorkBoardContext } from '@/lib/browser/navigation/browser-session-return-origin'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { Item, Workspace } from './work-board-rpc'

export function useBoardNavigation(setView: (view: string) => void) {
  const focus = useState<SessionFocusRequest>()
  const setFocus = focus[1]
  const [query, setQuery] = useState('')
  const [selectedId, select] = useState<string>()
  const [versionFilter, setVersionFilter] = useState<string | null>(null)
  const [history, setHistory] = useState(false)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  useLayoutEffect(
    () =>
      registerBrowserWorkBoardContext({
        current: { query, selectedId, versionFilter, decisionsOnly, history },
        restore: (context) => {
          setView('cockpit')
          select(context.selectedId)
          const location = context.location
          setFocus(location && { workId: location.workId, location })
          setQuery(context.query)
          setVersionFilter(context.versionFilter)
          setDecisionsOnly(context.decisionsOnly)
          setHistory(context.history)
        }
      }),
    [query, selectedId, versionFilter, decisionsOnly, history, setView, setFocus]
  )
  return {
    focus,
    history,
    setHistory,
    query,
    setQuery,
    selectedId,
    select,
    versionFilter,
    setVersionFilter,
    decisionsOnly,
    setDecisionsOnly,
    resetFilters(version: string | null) {
      setQuery('')
      setDecisionsOnly(false)
      setVersionFilter(version)
    }
  }
}

export function useWorkBoardWorkspace(cockpit: boolean, item?: Item, workspace?: Workspace) {
  const readOnly = item?.status === 'done' || item?.status === 'canceled' || !!workspace?.archivedAt
  const primaryWorktreeId = useAppStoreFields(
    ['repos', 'projectGroups', 'folderWorkspaces', 'worktreesByRepo'],
    (s) => {
      if (!cockpit || !item || readOnly) {
        return null
      }
      return primaryWorktree(s, item, workspace)
    }
  )
  return { readOnly, primaryWorktreeId }
}
export function primaryWorktree(
  s: Pick<AppState, 'repos' | 'projectGroups' | 'folderWorkspaces' | 'worktreesByRepo'>,
  item: Item,
  workspace?: Workspace
) {
  if (item.orcaWorktreeIds?.[0]) {
    return item.orcaWorktreeIds[0]
  }
  if (!workspace?.workspacePath) {
    return null
  }
  const folder = selectFolderWorkspaces(s).find(
    (f) =>
      f.folderPath === workspace.workspacePath &&
      getFolderWorkspaceHostId(f, s.projectGroups) === 'local'
  )
  if (folder) {
    return folderWorkspaceKey(folder.id)
  }
  for (const repo of s.repos) {
    if (getRepoExecutionHostId(repo) !== 'local') {
      continue
    }
    const match = selectWorktreesByRepo(s)[repo.id]?.find((w) => w.path === workspace.workspacePath)
    if (match) {
      return match.id
    }
  }
  return null
}
