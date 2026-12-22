import { maxWorkspaceRepositories } from '../../shared/work-items/workspace-limits.ts'
import { RepositoryBaseResolver, repositoryBasePlan } from './repository-base.ts'

export class WorkspaceRepositories {
  constructor(store, git, calendar) {
    this.store = store
    this.git = git
    this.calendar = calendar
    this.bases = new RepositoryBaseResolver()
  }

  #select(value, allowEmpty) {
    if (
      !Array.isArray(value) ||
      (!allowEmpty && !value.length) ||
      value.length > maxWorkspaceRepositories
    ) {
      throw new Error(`Workspace 必须选择 1 到 ${maxWorkspaceRepositories} 个仓库`)
    }
    const seen = new Set()
    return value.map((item) => {
      const repositoryId = typeof item?.repositoryId === 'string' ? item.repositoryId.trim() : ''
      if (!repositoryId || seen.has(repositoryId)) {
        throw new Error('仓库选择重复或无效')
      }
      seen.add(repositoryId)
      const repository = this.store.getRepository(repositoryId)
      if (!repository) {
        throw new Error(`仓库不存在：${repositoryId}`)
      }
      return {
        ...repository,
        repositoryId,
        baseBranch: item.baseBranch,
        branchName: item.branchName,
        reuseExistingBranch: item.reuseExistingBranch === true
      }
    })
  }

  #resolutions(repositories, { groupName, workspace }, preview) {
    const versions = groupName ? (this.calendar?.get().versions ?? []) : []
    return Promise.all(
      repositories.map((repo) => {
        const saved = workspace?.repositoryBases?.find((entry) => entry.repositoryId === repo.id)
        const cleaned = workspace?.repositories.find(
          (entry) => entry.repositoryId === repo.id && entry.status === 'cleaned'
        )
        const plan = repositoryBasePlan(
          repo,
          groupName ?? '',
          versions,
          repo.baseBranch,
          saved?.baseBranch ?? cleaned?.baseBranch
        )
        return this.bases.resolve(repo, plan, preview)
      })
    )
  }

  preview(value, context) {
    return this.#resolutions(this.#select(value, true), context, true)
  }

  async resolve(value, context) {
    const repositories = this.#select(value, context.allowEmpty)
    const resolutions = await this.#resolutions(repositories, context, false)
    const blocked = resolutions.filter((result) => result.status === 'blocked')
    if (blocked.length) {
      const explanation = blocked
        .map(
          ({ name, message, candidates }) =>
            `${name}：${message}。近期候选分支：${candidates.join('、') || '无'}。`
        )
        .join('\n')
      throw Object.assign(new Error(explanation), {
        code: 'invalid_argument',
        data: { blockedRepositories: blocked }
      })
    }
    for (const [index, repo] of repositories.entries()) {
      repo.baseBranch = await this.git.validateBranchName(resolutions[index].baseBranch)
      repo.branchName = repo.branchName ? await this.git.validateBranchName(repo.branchName) : null
    }
    return { repositories, resolutions }
  }
}
