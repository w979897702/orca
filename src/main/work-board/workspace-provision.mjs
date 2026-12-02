import { worktreeProblem, isRepairableWorktree } from './workspace-worktree-inspection.mjs'
import path from 'node:path'
import { lstatSync, existsSync } from 'node:fs'
import { mkdir, rename, realpath } from 'node:fs/promises'
import { copyWorktreeIncludes } from './worktree-include.mjs'
import { randomUUID } from 'node:crypto'
const INCLUDE_FAILURE = '准备 .worktreeinclude 失败：'

export function retryWorkspace(store, id, input = {}) {
  const workspace = store.getWorkspace(id)
  if (workspace.archivedAt) {
    throw new Error('已归档 Workspace 不能重试')
  }
  if (store.jobs.has(id)) {
    throw new Error('Workspace 正在准备，请稍后重试')
  }
  const requested = new Set(Array.isArray(input?.repositoryIds) ? input.repositoryIds : [])
  const reuse = new Set(
    Array.isArray(input?.reuseExistingBranches) ? input.reuseExistingBranches : []
  )
  const repair = new Set(
    Array.isArray(input?.repairInvalidWorktrees) ? input.repairInvalidWorktrees : []
  )
  const repositories = workspace.repositories
    .filter(
      (item) =>
        (item.status === 'failed' &&
          (!item.worktreeProblem ||
            (item.worktreeRepairable &&
              requested.has(item.repositoryId) &&
              repair.has(item.repositoryId))) &&
          (!requested.size || requested.has(item.repositoryId))) ||
        (item.status === 'cleaned' &&
          requested.has(item.repositoryId) &&
          reuse.has(item.repositoryId))
    )
    .map((item) => {
      const restoring =
        item.status === 'cleaned' ||
        Boolean(item.worktreeProblem) ||
        Boolean(item.baseCommit) ||
        item.error?.startsWith('恢复工作分支失败：')
      return {
        ...item,
        id: item.repositoryId,
        restoring,
        repairInvalid: Boolean(item.worktreeProblem),
        reuseExistingBranch: restoring || reuse.has(item.repositoryId)
      }
    })
  if (!repositories.length) {
    return workspace
  }
  scheduleProvision(store, id, repositories)
  return store.getWorkspace(id)
}

async function provision(store, workspaceId, repository) {
  const workspace = store.store.getWorkspace(workspaceId)
  const link = workspace?.repositories.find((item) => item.repositoryId === repository.id)
  if (!workspace || !link || workspace.archivedAt) {
    return
  }
  store.store.setWorkspaceRepositoryStatus(workspaceId, repository.id, 'creating')
  const resumeIncludes =
    repository.status === 'failed' &&
    Boolean(repository.baseCommit) &&
    !repository.repairInvalid &&
    (repository.error?.startsWith(INCLUDE_FAILURE) ||
      repository.error === '上次创建过程被中断，请重试')
  let preparingIncludes = resumeIncludes
  try {
    if (repository.repairInvalid) {
      if (!worktreeProblem(link) || !isRepairableWorktree(link)) {
        throw new Error('worktree 状态已变化或不能自动恢复，请重新检查')
      }
      const root = await realpath(workspace.workspacePath)
      const target = path.resolve(link.worktreePath)
      if (path.dirname(target) !== root) {
        throw new Error('worktree 路径不在 Workspace 根目录内')
      }
      if (existsSync(target)) {
        if (lstatSync(target).isSymbolicLink() || (await realpath(target)) !== target) {
          throw new Error('worktree 路径包含符号链接，请手动检查')
        }
        const backup = path.join(root, `.worktree-recovery-${randomUUID()}`)
        await mkdir(backup)
        await rename(target, path.join(backup, path.basename(target)))
        repository.backupPath = backup
      }
    }
    const result = await store.git.prepareWorktree({
      repository: { ...repository, baseBranch: link.baseBranch },
      branchName: link.branchName || workspace.branchName,
      worktreePath: link.worktreePath,
      reuseExistingBranch: repository.reuseExistingBranch,
      requireExistingBranch: repository.restoring,
      resumeIncludes
    })
    if (repository.sourceType === 'local') {
      store.store.setWorkspaceRepositoryStatus(workspaceId, repository.id, 'creating', {
        baseCommit: result.baseCommit
      })
      preparingIncludes = true
      await copyWorktreeIncludes(repository.sourcePath, link.worktreePath)
    }
    store.store.setWorkspaceRepositoryStatus(workspaceId, repository.id, 'ready', {
      baseCommit: result.baseCommit
    })
  } catch (error) {
    store.store.setWorkspaceRepositoryStatus(workspaceId, repository.id, 'failed', {
      error: `${preparingIncludes ? INCLUDE_FAILURE : repository.restoring ? '恢复工作分支失败：' : ''}${error instanceof Error ? error.message : 'worktree 创建失败'}${repository.backupPath ? `；残留文件已保存在 ${repository.backupPath}` : ''}`
    })
  }
  store.syncAgents(workspaceId)
}

export function scheduleProvision(store, workspaceId, repositories) {
  const current = store.jobs.get(workspaceId) || Promise.resolve()
  const bySource = Map.groupBy(repositories, (repository) => repository.sourcePath)
  const job = current
    .then(() =>
      Promise.all(
        Array.from(bySource.values(), async (entries) => {
          for (const repository of entries) {
            await provision(store, workspaceId, repository)
          }
        })
      )
    )
    .finally(() => {
      if (store.jobs.get(workspaceId) === job) {
        store.jobs.delete(workspaceId)
      }
    })
  store.jobs.set(workspaceId, job)
}
