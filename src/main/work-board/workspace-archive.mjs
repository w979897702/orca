import { releaseDeviceLeases } from './device-lease-client.mjs'
import { assertManagedDirectory } from './direct-workspace.mjs'
import { rm } from 'node:fs/promises'
import { assertWorkspaceRootDeletable } from './workspace-agents.mjs'

export async function archiveWorkspace(store, id, { recordOnly = false } = {}) {
  const workspace = recordOnly ? store.getWorkspaceRecord(id) : store.getWorkspace(id)
  if (workspace.archivedAt) {
    return workspace
  }
  const archived = store.store.archiveWorkspace(id)
  await releaseDeviceLeases(store.deviceLease, { workspaceId: id })
  return recordOnly ? archived : store.decorate(archived)
}

export function restoreWorkspace(store, id) {
  const workspace = store.getWorkspace(id)
  if (!workspace.archivedAt) {
    return workspace
  }
  return store.decorate(store.store.restoreWorkspace(id))
}

export async function removeWorkspaceWorktree(store, id, repository, inspection, options) {
  try {
    await store.git.removeWorktree(inspection, options)
  } catch (error) {
    // Git 删除并非原子操作：失败时标记、登记和目录可能已经部分移除。
    const workspace = store.store.getWorkspace(id)
    let state
    try {
      const current = await store.git.inspectCleanup({
        repository,
        branchName: workspace.branchName,
        worktreePath: repository.worktreePath,
        workspacePath: workspace.workspacePath,
        allowDirty: true,
        verifyOwnership: true
      })
      state = current.missing
        ? '目录已不存在，请重新清理以核对登记并更新记录'
        : 'worktree 仍可核验，请处理原始错误后重新清理'
    } catch (inspectionError) {
      state = inspectionError instanceof Error ? inspectionError.message : String(inspectionError)
    }
    const reason = `清理失败：${error instanceof Error ? error.message : String(error)}；删除后核验：${state}`
    store.store.setWorkspaceRepositoryStatus(id, repository.repositoryId, 'failed', {
      error: reason
    })
    if (!options?.preserveAgents) {
      store.syncAgents(id)
    }
    throw new Error(reason, { cause: error })
  }
  recordCleanedWorktree(store, id, repository.repositoryId, options)
}

export function recordCleanedWorktree(store, id, repositoryId, { preserveAgents = false } = {}) {
  store.store.setWorkspaceRepositoryStatus(id, repositoryId, 'cleaned')
  if (!preserveAgents) {
    store.syncAgents(id)
  }
}

export async function cleanupWorkspace(store, id) {
  const workspace = store.getWorkspace(id)
  assertManagedDirectory(workspace)
  if (!workspace.archivedAt) {
    throw new Error('请先归档 Workspace，再清理 worktree')
  }
  const targets = workspace.repositories.filter((repository) => repository.status !== 'cleaned')
  const inspections = []
  for (const repository of targets) {
    inspections.push({
      repository,
      inspection: await store.git.inspectCleanup({
        repository,
        branchName: workspace.branchName,
        worktreePath: repository.worktreePath,
        workspacePath: workspace.workspacePath
      })
    })
  }
  for (const { repository, inspection } of inspections) {
    await removeWorkspaceWorktree(store, id, repository, inspection)
  }
  store.syncAgents(id)
  return store.getWorkspace(id)
}

export async function cleanupArchivedWorkspaces(store, input) {
  if (input?.force !== true) {
    throw new Error('批量强制清理需要明确确认')
  }
  const archived = store.store.listWorkspaces({ archived: true })
  const result = {
    archivedCount: archived.length,
    removedCount: 0,
    missingCount: 0,
    failedCount: 0,
    warningCount: 0,
    failures: []
  }
  for (const workspace of archived) {
    try {
      assertManagedDirectory(workspace)
      if (store.jobs.has(workspace.id)) {
        throw new Error('Workspace 正在变更，请稍后重试')
      }
      const cleanup = await store.git.removeWorkspaceDirectory({
        workspacePath: workspace.workspacePath,
        workspaceRoot: store.store.getSettings().workspace_root,
        repositories: workspace.repositories
      })
      for (const repository of workspace.repositories) {
        store.store.setWorkspaceRepositoryStatus(workspace.id, repository.repositoryId, 'cleaned')
      }
      if (cleanup.removed) {
        result.removedCount += 1
      } else {
        result.missingCount += 1
      }
      result.warningCount += cleanup.warnings.length
    } catch (error) {
      result.failedCount += 1
      result.failures.push({
        workspaceId: workspace.id,
        name: workspace.name,
        message: (error instanceof Error ? error.message : 'Workspace 清理失败').slice(0, 1_000)
      })
    }
  }
  return result
}

export async function deleteWorkspace(store, id, input) {
  const workspace = store.getWorkspace(id)
  assertManagedDirectory(workspace)
  if (!workspace.archivedAt) {
    throw new Error('只有已归档 Workspace 可以永久删除')
  }
  if (workspace.repositories.some((repository) => repository.status !== 'cleaned')) {
    throw new Error('请先清理全部 worktree')
  }
  if (String(input?.confirmName || '').trim() !== workspace.name) {
    throw new Error('确认名称与 Workspace 名称不一致')
  }
  const root = assertWorkspaceRootDeletable(workspace)
  if (root.exists) {
    await rm(workspace.workspacePath, { recursive: true, force: false })
  }
  store.store.deleteWorkspace(id)
  await releaseDeviceLeases(store.deviceLease, { workspaceId: id })
  return { id, deleted: true }
}
