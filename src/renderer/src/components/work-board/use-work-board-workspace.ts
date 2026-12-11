import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useAppStore } from '@/store'
import type { Item, Workspace } from './work-board-rpc'

export function useWorkBoardWorkspace(cockpit: boolean, item?: Item, workspace?: Workspace) {
  const readOnly = item?.status === 'done' || item?.status === 'canceled' || !!workspace?.archivedAt
  const primaryWorktreeId = useAppStore((s) => {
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
  })
  return { readOnly, primaryWorktreeId }
}
