import { lstat, mkdir, rmdir } from 'node:fs/promises'
import { releaseDeviceLeases } from './device-lease-client.mjs'
import { sameWorkspaceRoot } from './work-board-worktree-id.ts'
import { isWorkspaceDirectory } from './workspace-directory.mjs'
import { directPath, isDirectWorkspace } from './direct-workspace.mjs'
import { workItemProjectName } from './work-item-project-name.mjs'

const historical = (item) => ['done', 'canceled'].includes(item.status)

export function workspaceRecovery({ host, items, workspaces, workItems, environments, withItem }) {
  async function registerWorkspace(item, directory, direct) {
    const repo =
      (await host.listVisibleRepos()).find(
        (repo) =>
          repo.path === directory &&
          !repo.connectionId &&
          (!repo.executionHostId || repo.executionHostId === 'local')
      ) ?? (await host.addRepo(directory, 'folder', undefined, workItemProjectName(item)))
    if ((!direct && repo.kind !== 'folder') || repo.path !== directory) {
      throw new Error('Orca 项目与 Work 文件夹不匹配')
    }
    const worktreeId = `${repo.id}::${directory}`
    const name = workItemProjectName(item)
    if (!direct && repo.displayName !== name) {
      await host.updateProjectHostSetup({
        setupId: repo.id,
        hostId: 'local',
        updates: { displayName: name }
      })
    }
    const root = await host.showManagedWorktree(`id:${worktreeId}`, 'local')
    if (!direct && root.displayName !== name) {
      await host.updateManagedWorktreeMeta(`id:${worktreeId}`, {
        displayName: name,
        displayNameIsPinned: true
      })
    }
    return { ...root, worktreeId }
  }

  async function restore(item, workspace) {
    const { id, workspacePath } = workspace
    const direct = isDirectWorkspace(workspace)
    let created
    let row
    try {
      if (!direct) {
        if (item.workspaceBinding !== 'exclusive' || item.workspaceId !== id) {
          throw new Error('工作区归属已变化，请刷新看板')
        }
        const exists = await workspaces.git.inspectWorkspaceDirectory({
          ...workspace,
          workspaceRoot: workspaces.store.getSettings().workspace_root
        })
        if (!exists) {
          await mkdir(workspacePath, { recursive: false })
          created = await lstat(workspacePath)
        }
      }
      if (directPath(workspacePath) !== workspacePath) {
        throw new Error('工作区根目录已变化')
      }
      workspaces.restoreWorkspace(id)
      row = await registerWorkspace(item, workspacePath, direct)
      const previous = new Set(
        (item.orcaSessions ?? [])
          .map((s) => s.worktreeId)
          .filter((key) => key !== row.worktreeId && sameWorkspaceRoot(key, workspacePath))
      )
      await host.rekeyWorkspace(workspacePath, row.worktreeId)
      if (previous.size) {
        items.transaction(() => {
          const update = items.db.prepare(
            'UPDATE work_item_orca_sessions SET worktree_id=? WHERE work_item_id=? AND worktree_id=?'
          )
          for (const key of previous) {
            update.run(row.worktreeId, item.id, key)
          }
        })
      }
      if (!direct) {
        if (directPath(workspacePath) !== workspacePath) {
          throw new Error('工作区根目录已变化')
        }
        workspaces.syncAgents(id)
        const { contextSyncWarning } = environments.syncItem(items.getItem(item.id))
        if (contextSyncWarning) {
          throw new Error(contextSyncWarning)
        }
      }
    } catch (error) {
      if (workspace.archivedAt) {
        await workspaces.archiveWorkspace(id)
      }
      if (created) {
        try {
          const current = await lstat(workspacePath)
          if (current.dev === created.dev && current.ino === created.ino) {
            await rmdir(workspacePath)
          }
        } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') {
            console.warn('恢复失败，保留新建的工作区目录', workspacePath, cleanupError)
          }
        }
      }
      throw error
    }
    await host.retryArchivedSessions(id)
    return row
  }

  async function resolveLinked(item, workspace, linked, row) {
    const directory = workspace.workspacePath
    const recoverable = !historical(item) && sameWorkspaceRoot(linked.worktreeId, directory)
    if (!row) {
      try {
        const root = await host.showManagedWorktree(`id:${linked.worktreeId}`, 'local')
        row = { ...root, worktreeId: linked.worktreeId }
      } catch (error) {
        if (
          !recoverable ||
          (error.message !== 'selector_not_found' && error.code !== 'selector_not_found')
        ) {
          throw error
        }
      }
    }
    if (
      recoverable &&
      (!row ||
        (row.worktreeId !== linked.worktreeId && sameWorkspaceRoot(row.worktreeId, directory)))
    ) {
      row = await restore(item, workspace)
      item = items.getItem(item.id)
    }
    return { item, row }
  }

  async function restoreWorkspace(id) {
    const owner = items.db
      .prepare(`SELECT i.id FROM work_item_workspace_owners o JOIN work_items i ON i.id=o.work_item_id
      WHERE o.workspace_id=? AND i.deleted_at IS NULL`)
      .get(id)
    if (!owner) {
      const result = workspaces.restoreWorkspace(id)
      await host.retryArchivedSessions(id)
      return result
    }
    return withItem(owner.id, async (key) => {
      const { item, workspace } = environments.getContext(key)
      if (workspace?.id !== id || item.workspaceBinding !== 'exclusive') {
        throw new Error('工作区归属已变化，请刷新看板')
      }
      if (historical(item)) {
        throw new Error('已完成或已取消的工作项请先改回活跃状态再恢复环境')
      }
      await restore(item, workspace)
      return workspaces.getWorkspace(id)
    })
  }

  function mutate(operation, id, input, actor) {
    return withItem(id, async (key) => {
      const previous = items.itemRow(key)
      const item =
        operation === 'move'
          ? workItems.moveItem(key, input, actor)
          : workItems.updateItemRecord(key, input, actor)
      if (!historical(previous) && historical(item)) {
        void releaseDeviceLeases(workspaces.deviceLease, { workId: item.identifier })
      }
      if (historical(previous) && !historical(item) && item.workspaceBinding === 'exclusive') {
        const workspace = workspaces.store.getWorkspace(item.workspaceId)
        if (
          workspace?.archivedAt &&
          (!isDirectWorkspace(workspace) || isWorkspaceDirectory(workspace.workspacePath))
        ) {
          await restore(item, workspace)
          return { ...item, orcaSessions: items.getItem(key).orcaSessions }
        }
      }
      return environments.syncItem(item)
    })
  }
  return { registerWorkspace, resolveLinked, restore, restoreWorkspace, mutate }
}

export function sessionKey(session) {
  return `orca:${session.kind}:${session.sessionId}`
}
export function linkedSession(item, key) {
  return item.orcaSessions?.find((session) => sessionKey(session) === key)
}

export function cleanedConversation({ item, workspace }, selected) {
  if (
    item.status === 'done' &&
    workspace &&
    !workspace.workspaceAvailable &&
    workspace.repositories.every((r) => r.status === 'cleaned')
  ) {
    const session = linkedSession(item, selected || item.orcaCoordinator)
    if (session?.kind === 'chat') {
      return { key: sessionKey(session), session }
    }
  }
}
