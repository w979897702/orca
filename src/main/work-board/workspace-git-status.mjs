import { batches } from './board-item-rows.mjs'
import { boardSpaces } from './board-workspaces.mjs'
import { realpath } from 'node:fs/promises'

import { runWorkBoardCommand as exec } from './work-board-command.mjs'
const MAX_AGE = 15_000
export function needsGitRefresh(cached) {
  return !cached?.attemptedAt || Date.now() - Date.parse(cached.attemptedAt) >= MAX_AGE
}

const fingerprintFor = (repositories) =>
  JSON.stringify([
    2,
    repositories.map((repo) => [repo.repositoryId, repo.name, repo.worktreePath, repo.status])
  ])

async function git(cwd, args) {
  const { stdout } = await exec('git', ['--no-optional-locks', '-C', cwd, ...args], {
    timeout: 10_000,
    maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8'
  })
  return stdout.trim()
}

export async function inspectRepositoryChanges(cwd) {
  if (
    (await realpath(await git(cwd, ['rev-parse', '--show-toplevel']))) !== (await realpath(cwd))
  ) {
    throw new Error('仓库根目录不匹配，无法检查 Git 状态')
  }
  if (await git(cwd, ['status', '--porcelain=v1', '--untracked-files=normal'])) {
    return true
  }
  // 空仓库尚无 HEAD；其它 Git 错误必须保留，不能当作没有改动。
  try {
    await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  } catch (error) {
    if (error.code === 1) {
      return false
    }
    throw error
  }
  // 工作分支可能仍跟踪基准分支；比较全部远端引用避免已推送提交被误报。
  return Boolean(await git(cwd, ['rev-list', '--max-count=1', 'HEAD', '--not', '--remotes']))
}

export class WorkspaceGitStatus {
  constructor(workspaces) {
    this.workspaces = workspaces
    this.db = workspaces.store.db
    this.db.exec(`CREATE TABLE IF NOT EXISTS workspace_git_status_cache (
      workspace_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, payload TEXT NOT NULL
    )`)
    this.pending = new Map()
    this.running = 0
  }

  purgeOrphans() {
    this.db.exec(
      'DELETE FROM workspace_git_status_cache WHERE workspace_id NOT IN (SELECT id FROM workspaces)'
    )
  }

  refresh(items) {
    this.decorate(items, boardSpaces(this.db, items), true)
    this.#drain()
  }

  decorate(items, spaces = boardSpaces(this.db, items), refresh = false) {
    const cache = new Map(
      batches([...spaces.keys()], (marks, batch) =>
        this.db
          .prepare(`SELECT * FROM workspace_git_status_cache WHERE workspace_id IN (${marks})`)
          .all(...batch)
          .map((row) => [row.workspace_id, row])
      )
    )
    return items.map((item) => {
      if (!item.workspaceId) {
        return item
      }
      const workspace = spaces.get(item.workspaceId)
      if (!workspace) {
        return item
      }
      const repositories = workspace.repositories.filter((repo) => repo.status !== 'cleaned')
      if (!repositories.length) {
        return item
      }
      const fingerprint = fingerprintFor(repositories)
      const row = cache.get(workspace.id)
      const cached = row?.fingerprint === fingerprint ? JSON.parse(row.payload) : null
      if (needsGitRefresh(cached)) {
        if (refresh && !this.pending.has(workspace.id)) {
          this.pending.set(workspace.id, { workspace, repositories, fingerprint, cached })
        }
      }
      return {
        ...item,
        workspaceGitStatus: cached ?? {
          hasChanges: null,
          checkedAt: null,
          error: null,
          repositories: repositories.map((repo) => ({
            repositoryId: repo.repositoryId,
            name: repo.name,
            hasChanges: null,
            checkedAt: null,
            error: null
          }))
        }
      }
    })
  }

  #drain() {
    for (const [id, entry] of this.pending) {
      if (this.running >= 2) {
        break
      }
      if (entry.running) {
        continue
      }
      entry.running = true
      this.running++
      void this.#refresh(entry)
        .catch((error) => {
          // 持久层故障与 Git 读取失败分开报告；不能产生未处理的后台拒绝。
          console.error('保存 Workspace Git 状态失败', error)
        })
        .finally(() => {
          this.pending.delete(id)
          this.running--
          this.#drain()
        })
    }
  }

  async #refresh({ workspace, repositories, fingerprint, cached }) {
    const results = []
    for (const repo of repositories) {
      const previous = cached?.repositories?.find(
        (entry) => entry.repositoryId === repo.repositoryId
      )
      try {
        if (repo.status !== 'ready') {
          throw new Error('仓库尚未就绪')
        }
        const hasChanges = await inspectRepositoryChanges(repo.worktreePath)
        results.push({
          repositoryId: repo.repositoryId,
          name: repo.name,
          hasChanges,
          checkedAt: new Date().toISOString(),
          error: null
        })
      } catch (error) {
        results.push({
          repositoryId: repo.repositoryId,
          name: repo.name,
          hasChanges: previous?.hasChanges ?? null,
          checkedAt: previous?.checkedAt ?? null,
          error: String(error.message).slice(0, 600)
        })
      }
    }
    const attemptedAt = new Date().toISOString()
    const errors = results.filter((repo) => repo.error).map((repo) => `${repo.name}：${repo.error}`)
    const payload = {
      repositories: results,
      hasChanges: results.some((repo) => repo.hasChanges === true)
        ? true
        : results.some((repo) => repo.hasChanges === null)
          ? null
          : false,
      checkedAt: errors.length ? (cached?.checkedAt ?? null) : attemptedAt,
      attemptedAt,
      error: errors.length ? errors.join('\n') : null
    }
    // 删除或重新绑定仓库期间完成的旧检查不再写回。
    const current = this.workspaces.store.getWorkspace(workspace.id)
    if (
      !current ||
      fingerprintFor(current.repositories.filter((repo) => repo.status !== 'cleaned')) !==
        fingerprint
    ) {
      return
    }
    this.db
      .prepare(
        'INSERT INTO workspace_git_status_cache VALUES (?, ?, ?) ON CONFLICT(workspace_id) DO UPDATE SET fingerprint = excluded.fingerprint, payload = excluded.payload'
      )
      .run(workspace.id, fingerprint, JSON.stringify(payload))
  }
}
