import { tableExists, migrate, recoverInterruptedWork } from './workspace-schema.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
export const DEFAULT_WORKSPACE_ROOT = path.join(os.homedir(), 'CodexWorkspaces')

function now() {
  return new Date().toISOString()
}

function mapRepository(row) {
  if (!row) {
    return null
  }
  return {
    id: row.id,
    name: row.name,
    remoteUrl: row.remote_url,
    defaultBranch: row.default_branch,
    sourcePath: row.source_path,
    sourceType: row.source_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function mapWorkspaceRepository(row) {
  return {
    repositoryId: row.repository_id,
    name: row.name,
    remoteUrl: row.remote_url,
    defaultBranch: row.default_branch,
    sourcePath: row.source_path,
    sourceType: row.source_type,
    baseBranch: row.base_branch,
    worktreePath: row.worktree_path,
    baseCommit: row.base_commit,
    branchName: row.branch_name || null,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function mapWorkspace(row) {
  if (!row) {
    return null
  }
  return {
    id: row.id,
    name: row.name,
    branchName: row.branch_name,
    workspacePath: row.workspace_path,
    status: row.status,
    androidSimulator: row.android_simulator,
    iosSimulator: row.ios_simulator,
    simulatorError: row.simulator_error,
    agentsError: row.agents_error,
    archivedAt: row.archived_at,
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class ControlCenterStore {
  constructor({ databasePath, workspaceRoot = DEFAULT_WORKSPACE_ROOT } = {}) {
    this.databasePath = databasePath
    if (databasePath !== ':memory:') {
      mkdirSync(path.dirname(databasePath), { recursive: true })
    }
    this.db = new DatabaseSync(databasePath)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;')
    }
    this.#migrate(workspaceRoot)
    this.#recoverInterruptedWork()
  }

  #migrate(...args) {
    return migrate(this, ...args)
  }

  #recoverInterruptedWork(...args) {
    return recoverInterruptedWork(this, ...args)
  }

  transaction(operation) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all()
    return Object.fromEntries(rows.map((row) => [row.key, row.value]))
  }

  setWorkspaceRoot(workspaceRoot) {
    this.db
      .prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES ('workspace_root', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
      .run(workspaceRoot, now())
    return this.getSettings()
  }

  setAutoTrustWorkspaces(enabled) {
    this.db
      .prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('auto_trust_workspaces', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(String(enabled), now())
  }

  setAutoTrustNativeProjects(enabled) {
    this.db
      .prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('auto_trust_native_projects', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(String(enabled), now())
  }

  listRepositories() {
    return this.db
      .prepare('SELECT * FROM repositories ORDER BY name COLLATE NOCASE')
      .all()
      .map(mapRepository)
  }

  getRepository(id) {
    return mapRepository(this.db.prepare('SELECT * FROM repositories WHERE id = ?').get(id))
  }

  createRepository(repository) {
    const timestamp = now()
    this.db
      .prepare(
        `INSERT INTO repositories (id, name, remote_url, default_branch, source_path, source_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        repository.id,
        repository.name,
        repository.remoteUrl,
        repository.defaultBranch,
        repository.sourcePath,
        repository.sourceType,
        timestamp,
        timestamp
      )
    return this.getRepository(repository.id)
  }

  updateRepository(id, repository) {
    this.db
      .prepare('UPDATE repositories SET name = ?, default_branch = ?, updated_at = ? WHERE id = ?')
      .run(repository.name, repository.defaultBranch, now(), id)
    return this.getRepository(id)
  }

  removeRepositoryRegistration(id) {
    const { changes } = this.db
      .prepare(`
      DELETE FROM repositories
      WHERE id = ?1
        AND NOT EXISTS (SELECT 1 FROM workspace_repositories WHERE repository_id = ?1)
        AND NOT EXISTS (SELECT 1 FROM workspace_repository_bases WHERE repository_id = ?1)
    `)
      .run({ 1: id })
    if (!changes) {
      throw new Error(
        this.getRepository(id) ? '工作区仍引用此仓库，无法删除登记' : '仓库登记不存在'
      )
    }
    return { id }
  }

  #hydrateWorkspace(row) {
    const workspace = mapWorkspace(row)
    if (!workspace) {
      return null
    }
    workspace.repositories = this.db
      .prepare(`
      SELECT wr.*, r.name, r.remote_url, r.default_branch, r.source_path, r.source_type
      FROM workspace_repositories wr JOIN repositories r ON r.id = wr.repository_id
      WHERE wr.workspace_id = ? ORDER BY r.name COLLATE NOCASE
    `)
      .all(workspace.id)
      .map(mapWorkspaceRepository)
    workspace.repositoryBases = this.db
      .prepare(
        'SELECT repository_id, base_branch FROM workspace_repository_bases WHERE workspace_id = ?'
      )
      .all(workspace.id)
      .map((row) => ({ repositoryId: row.repository_id, baseBranch: row.base_branch }))
    workspace.resources = this.db
      .prepare(
        'SELECT id, name, url, sort_order, created_at, updated_at FROM workspace_resources WHERE workspace_id = ? ORDER BY sort_order, created_at'
      )
      .all(workspace.id)
      .map((resource) => ({
        id: resource.id,
        name: resource.name,
        url: resource.url,
        sortOrder: Number(resource.sort_order),
        createdAt: resource.created_at,
        updatedAt: resource.updated_at
      }))
    return workspace
  }

  listWorkspaces({ archived } = {}) {
    const where =
      archived === true
        ? 'WHERE archived_at IS NOT NULL'
        : archived === false
          ? 'WHERE archived_at IS NULL'
          : ''
    return this.db
      .prepare(`SELECT * FROM workspaces ${where} ORDER BY sort_order, updated_at DESC, id`)
      .all()
      .map((row) => this.#hydrateWorkspace(row))
  }

  getWorkspace(id) {
    return this.#hydrateWorkspace(this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id))
  }

  isWorkspaceIdTaken(id) {
    return Boolean(
      this.getWorkspace(id) ||
      (tableExists(this.db, 'work_item_workspace_owners') &&
        this.db.prepare('SELECT 1 FROM work_item_workspace_owners WHERE workspace_id = ?').get(id))
    )
  }

  createWorkspace(workspace, repositories, resources, { onCreated } = {}) {
    const timestamp = now()
    this.transaction(() => {
      if (this.isWorkspaceIdTaken(workspace.id)) {
        throw new Error('Workspace ID 已存在或属于历史工作项，不能再次分配')
      }
      const sortOrder = Number(
        this.db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM workspaces WHERE archived_at IS NULL'
          )
          .get().value
      )
      this.db
        .prepare(`
        INSERT INTO workspaces (id, name, branch_name, workspace_path, status, android_simulator, ios_simulator, simulator_error, agents_error, archived_at, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'creating', ?, ?, NULL, NULL, NULL, ?, ?, ?)
      `)
        .run(
          workspace.id,
          workspace.name,
          workspace.branchName,
          workspace.workspacePath,
          workspace.androidSimulator,
          workspace.iosSimulator,
          sortOrder,
          timestamp,
          timestamp
        )
      this.#replaceSimulatorLocks(
        workspace.id,
        workspace.androidSimulator,
        workspace.iosSimulator,
        timestamp
      )
      const insertRepository = this.db.prepare(`
        INSERT INTO workspace_repositories (workspace_id, repository_id, base_branch, worktree_path, branch_name, base_commit, status, error, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, 'pending', NULL, ?, ?)
      `)
      for (const repository of repositories) {
        insertRepository.run(
          workspace.id,
          repository.repositoryId,
          repository.baseBranch,
          repository.worktreePath,
          repository.branchName ?? null,
          timestamp,
          timestamp
        )
      }
      this.#replaceResources(workspace.id, resources, timestamp)
      // 工作项专属归属与环境记录同事务落库，失败时不能留下未绑定的新环境。
      onCreated?.(workspace.id)
    })
    return this.getWorkspace(workspace.id)
  }

  updateWorkspace(id, changes) {
    const current = this.getWorkspace(id)
    if (!current) {
      return null
    }
    const timestamp = now()
    this.transaction(() => {
      this.#replaceSimulatorLocks(id, changes.androidSimulator, changes.iosSimulator, timestamp)
      this.db
        .prepare(
          `UPDATE workspaces SET name = ?, android_simulator = ?, ios_simulator = ?, simulator_error = NULL, updated_at = ? WHERE id = ?`
        )
        .run(changes.name, changes.androidSimulator, changes.iosSimulator, timestamp, id)
      this.#replaceResources(id, changes.resources, timestamp)
    })
    return this.getWorkspace(id)
  }

  moveWorkspace(id, beforeWorkspaceId) {
    const workspace = this.getWorkspace(id)
    if (!workspace) {
      return null
    }
    const archived = Boolean(workspace.archivedAt)
    const orderedIds = this.listWorkspaces({ archived })
      .map((item) => item.id)
      .filter((workspaceId) => workspaceId !== id)
    const beforeIndex =
      beforeWorkspaceId === null ? orderedIds.length : orderedIds.indexOf(beforeWorkspaceId)
    if (beforeIndex < 0) {
      throw new Error('排序目标不在当前 Workspace 分区')
    }
    orderedIds.splice(beforeIndex, 0, id)
    this.transaction(() => {
      const update = this.db.prepare('UPDATE workspaces SET sort_order = ? WHERE id = ?')
      orderedIds.forEach((workspaceId, index) => update.run(index, workspaceId))
    })
    return this.getWorkspace(id)
  }

  #replaceResources(workspaceId, resources, timestamp) {
    this.db.prepare('DELETE FROM workspace_resources WHERE workspace_id = ?').run(workspaceId)
    const insert = this.db.prepare(
      'INSERT INTO workspace_resources (id, workspace_id, name, url, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    resources.forEach((resource, index) =>
      insert.run(
        resource.id || randomUUID(),
        workspaceId,
        resource.name,
        resource.url,
        index,
        timestamp,
        timestamp
      )
    )
  }

  simulatorLeases(workId, platform) {
    return this.db
      .prepare(
        'SELECT device, selector, owner, lease_id AS leaseId, created_at AS createdAt FROM simulator_leases WHERE work_id=? AND platform=?'
      )
      .all(workId, platform)
  }

  acquireSimulator(item, owner, platform, candidates) {
    return this.transaction(() => {
      const workspace = this.getWorkspace(item.workspaceId)
      if (
        !workspace ||
        workspace.archivedAt ||
        item.workspaceBinding !== 'exclusive' ||
        ['done', 'canceled'].includes(item.status)
      ) {
        throw new Error('需要未结束 Work 的专属环境')
      }
      const existing = this.simulatorLeases(item.identifier, platform).find(
        (row) => row.owner === owner
      )
      if (existing) {
        return { status: 'acquired', ...existing }
      }
      const bound = workspace[`${platform}Simulator`]
      for (const { device, selector } of candidates) {
        if (bound && bound !== device && bound !== selector) {
          continue
        }
        if (
          this.db
            .prepare(
              'SELECT 1 FROM simulator_locks WHERE platform=? AND simulator_id IN (?,?) AND workspace_id<>?'
            )
            .get(platform, device, selector, workspace.id)
        ) {
          continue
        }
        if (
          this.db
            .prepare('SELECT 1 FROM simulator_leases WHERE platform=? AND selector=?')
            .get(platform, selector)
        ) {
          continue
        }
        const leaseId = randomUUID()
        this.db
          .prepare('INSERT INTO simulator_leases VALUES (?,?,?,?,?,?,?,?)')
          .run(platform, device, selector, workspace.id, item.identifier, owner, leaseId, now())
        return { status: 'acquired', device, selector, leaseId, owner }
      }
      return { status: 'waiting', reason: '暂无可领取的专用模拟器' }
    })
  }

  releaseSimulator(workId, owner, platform, leaseId) {
    const result = this.db
      .prepare(
        'DELETE FROM simulator_leases WHERE work_id=? AND owner=? AND platform=? AND lease_id=?'
      )
      .run(workId, owner, platform, leaseId)
    if (!result.changes) {
      throw new Error('占用记录与当前会话或领取凭据不匹配')
    }
    return { status: 'released' }
  }

  reclaimSimulator(workId, caller, { platform, leaseId, owner, selector, ownerStopped }) {
    if (ownerStopped !== true) {
      throw new Error('主控须先核实原执行会话已停止')
    }
    if (![owner, selector, leaseId].every((value) => typeof value === 'string' && value.length)) {
      throw new Error('需要原会话、设备标识和租约凭据')
    }
    const result = this.db
      .prepare(`DELETE FROM simulator_leases
      WHERE work_id = ? AND owner = ? AND platform = ? AND selector = ? AND lease_id = ?
      AND EXISTS (SELECT 1 FROM work_items w JOIN work_item_orca_coordinators c ON c.work_item_id = w.id
        WHERE w.identifier = simulator_leases.work_id AND c.session_key = ?)`)
      .run(workId, owner, platform, selector, leaseId, caller)
    if (!result.changes) {
      throw new Error('当前 Work 的主控绑定或目标租约不匹配，请重新核对')
    }
    return { status: 'released' }
  }

  #replaceSimulatorLocks(workspaceId, androidSimulator, iosSimulator, timestamp) {
    for (const [platform, simulator] of [
      ['android', androidSimulator],
      ['ios', iosSimulator]
    ]) {
      if (!simulator) {
        continue
      }
      if (
        this.db
          .prepare(
            'SELECT 1 FROM simulator_leases WHERE platform=? AND (device=? OR selector=?) AND workspace_id<>?'
          )
          .get(platform, simulator, simulator, workspaceId)
      ) {
        throw new Error('设备正在其他 Workspace 的会话中使用')
      }
      const conflict = this.db
        .prepare(
          'SELECT workspace_id FROM simulator_locks WHERE platform = ? AND simulator_id = ? AND workspace_id <> ?'
        )
        .get(platform, simulator, workspaceId)
      if (conflict) {
        throw new Error(
          `${platform === 'android' ? 'Android' : 'iOS'} 模拟器已被其他 Workspace 锁定`
        )
      }
    }
    this.db.prepare('DELETE FROM simulator_locks WHERE workspace_id = ?').run(workspaceId)
    const insert = this.db.prepare(
      'INSERT INTO simulator_locks (platform, simulator_id, workspace_id, created_at) VALUES (?, ?, ?, ?)'
    )
    if (androidSimulator) {
      insert.run('android', androidSimulator, workspaceId, timestamp)
    }
    if (iosSimulator) {
      insert.run('ios', iosSimulator, workspaceId, timestamp)
    }
  }

  setWorkspaceRepositoryBase(workspaceId, repositoryId, baseBranch) {
    this.transaction(() => {
      this.db
        .prepare(`INSERT INTO workspace_repository_bases (workspace_id, repository_id, base_branch) VALUES (?, ?, ?)
        ON CONFLICT(workspace_id, repository_id) DO UPDATE SET base_branch = excluded.base_branch`)
        .run(workspaceId, repositoryId, baseBranch)
      this.db
        .prepare(
          'UPDATE workspace_repositories SET base_branch = ?, updated_at = ? WHERE workspace_id = ? AND repository_id = ?'
        )
        .run(baseBranch, now(), workspaceId, repositoryId)
    })
    return this.getWorkspace(workspaceId)
  }

  addWorkspaceRepository(workspaceId, repository) {
    const timestamp = now()
    this.db
      .prepare(`
      INSERT INTO workspace_repositories (workspace_id, repository_id, base_branch, worktree_path, branch_name, base_commit, status, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, 'pending', NULL, ?, ?)
    `)
      .run(
        workspaceId,
        repository.repositoryId,
        repository.baseBranch,
        repository.worktreePath,
        repository.branchName ?? null,
        timestamp,
        timestamp
      )
    this.db
      .prepare(
        "UPDATE workspaces SET status = 'creating', updated_at = ? WHERE id = ? AND archived_at IS NULL"
      )
      .run(timestamp, workspaceId)
    return this.getWorkspace(workspaceId)
  }

  setWorkspaceRepositoryBranch(workspaceId, repositoryId, branchName) {
    this.db
      .prepare(
        'UPDATE workspace_repositories SET branch_name = ?, updated_at = ? WHERE workspace_id = ? AND repository_id = ?'
      )
      .run(branchName, now(), workspaceId, repositoryId)
    return this.getWorkspace(workspaceId)
  }

  setWorkspaceRepositoryStatus(
    workspaceId,
    repositoryId,
    status,
    { baseCommit = null, error = null } = {}
  ) {
    const timestamp = now()
    this.db
      .prepare(
        `UPDATE workspace_repositories SET status = ?, base_commit = COALESCE(?, base_commit), error = ?, updated_at = ? WHERE workspace_id = ? AND repository_id = ?`
      )
      .run(status, baseCommit, error, timestamp, workspaceId, repositoryId)
    this.refreshWorkspaceStatus(workspaceId)
    return this.getWorkspace(workspaceId)
  }

  refreshWorkspaceStatus(workspaceId) {
    const workspace = this.getWorkspace(workspaceId)
    if (!workspace || workspace.archivedAt) {
      return workspace
    }
    const statuses = workspace.repositories.map((repository) => repository.status)
    const status = statuses.some((value) => value === 'failed')
      ? 'error'
      : statuses.some((value) => ['pending', 'creating'].includes(value))
        ? 'creating'
        : 'ready'
    this.db
      .prepare('UPDATE workspaces SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now(), workspaceId)
    return this.getWorkspace(workspaceId)
  }

  setWorkspaceAgentsError(workspaceId, error) {
    this.db
      .prepare('UPDATE workspaces SET agents_error = ?, updated_at = ? WHERE id = ?')
      .run(error || null, now(), workspaceId)
    return this.getWorkspace(workspaceId)
  }

  archiveWorkspace(id) {
    const timestamp = now()
    this.transaction(() => {
      const sortOrder = Number(
        this.db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM workspaces WHERE archived_at IS NOT NULL'
          )
          .get().value
      )
      this.db.prepare('DELETE FROM simulator_locks WHERE workspace_id = ?').run(id)
      this.db
        .prepare(
          "UPDATE workspaces SET status = 'archived', archived_at = ?, sort_order = ?, updated_at = ? WHERE id = ?"
        )
        .run(timestamp, sortOrder, timestamp, id)
    })
    return this.getWorkspace(id)
  }

  restoreWorkspace(id) {
    const workspace = this.getWorkspace(id)
    if (!workspace) {
      return null
    }
    const timestamp = now()
    this.transaction(() => {
      const sortOrder = Number(
        this.db
          .prepare(
            'SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM workspaces WHERE archived_at IS NULL'
          )
          .get().value
      )
      this.#replaceSimulatorLocks(id, workspace.androidSimulator, workspace.iosSimulator, timestamp)
      this.db
        .prepare(
          'UPDATE workspaces SET archived_at = NULL, sort_order = ?, simulator_error = NULL, updated_at = ? WHERE id = ?'
        )
        .run(sortOrder, timestamp, id)
    })
    return this.refreshWorkspaceStatus(id)
  }

  removeWorkspaceRepository(id, repositoryId) {
    this.db
      .prepare('DELETE FROM workspace_repositories WHERE workspace_id = ? AND repository_id = ?')
      .run(id, repositoryId)
    return this.refreshWorkspaceStatus(id)
  }

  deleteWorkspace(id) {
    this.db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
  }

  close() {
    this.db.close()
  }
}
