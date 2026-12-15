import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useEffect, useRef, useLayoutEffect, useState } from 'react'
import { registerBrowserWorkBoardContext } from '@/lib/browser/navigation/browser-session-return-origin'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useAppStore } from '@/store'
import type { Item, Workspace } from './work-board-rpc'

export function useBoardNavigation(setView: (view: string) => void) {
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
          setQuery(context.query)
          setVersionFilter(context.versionFilter)
          setDecisionsOnly(context.decisionsOnly)
          setHistory(context.history)
        }
      }),
    [query, selectedId, versionFilter, decisionsOnly, history, setView]
  )
  return {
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

export function useCockpitSidebar(cockpit: boolean) {
  const sidebarExpandedByUser = useRef(false)
  useEffect(() => {
    if (!cockpit || sidebarExpandedByUser.current) {
      return
    }
    useAppStore.getState().setSidebarOpen(false)
    return useAppStore.subscribeKeys(['sidebarOpen'], (state, previous) => {
      if (state.sidebarOpen && !previous.sidebarOpen) {
        sidebarExpandedByUser.current = true
      }
    })
  }, [cockpit])
  return () => {
    sidebarExpandedByUser.current = true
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
        const match = selectWorktreesByRepo(s)[repo.id]?.find(
          (w) => w.path === workspace.workspacePath
        )
        if (match) {
          return match.id
        }
      }
      return null
    }
  )
  return { readOnly, primaryWorktreeId }
}
