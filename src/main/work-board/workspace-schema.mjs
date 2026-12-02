import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
const now = () => new Date().toISOString()
const LEGACY_TABLES = [
  'assignment_threads',
  'workspace_revisions',
  'requirement_lane_profiles',
  'requirement_platform_verifications',
  'requirement_dependencies',
  'requirement_delivery_rounds',
  'requirement_cycles',
  'requirement_tasks',
  'requirement_threads',
  'requirement_repositories',
  'requirements'
]

export function tableExists(database, table) {
  return Boolean(
    database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table)
  )
}

export function migrate(store, workspaceRoot) {
  store.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS repositories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        remote_url TEXT NOT NULL,
        default_branch TEXT NOT NULL,
        source_path TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (source_type IN ('local', 'managed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
  const legacyPresent = tableExists(store.db, 'requirements')
  const schemaVersion = store.db
    .prepare("SELECT value FROM settings WHERE key = 'workspace_schema_version'")
    .get()?.value
  if (legacyPresent && schemaVersion !== '1') {
    backupLegacyDatabase(store)
  }

  store.db.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        branch_name TEXT NOT NULL,
        workspace_path TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('creating', 'ready', 'error', 'archived')),
        android_simulator TEXT,
        ios_simulator TEXT,
        simulator_error TEXT,
        agents_error TEXT,
        archived_at TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS workspace_repositories (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE RESTRICT,
        base_branch TEXT NOT NULL,
        worktree_path TEXT NOT NULL,
        base_commit TEXT,
        status TEXT NOT NULL CHECK (status IN ('pending', 'creating', 'ready', 'failed', 'cleaned')),
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, repository_id)
      );
      CREATE TABLE IF NOT EXISTS workspace_repository_bases (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
        base_branch TEXT NOT NULL,
        PRIMARY KEY (workspace_id, repository_id)
      );
      CREATE TABLE IF NOT EXISTS workspace_resources (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS simulator_leases (
        platform TEXT NOT NULL, device TEXT NOT NULL, selector TEXT NOT NULL, workspace_id TEXT NOT NULL,
        work_id TEXT NOT NULL, owner TEXT NOT NULL, lease_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
        PRIMARY KEY(platform, selector), UNIQUE(work_id, owner, platform)
      );
      CREATE TABLE IF NOT EXISTS simulator_locks (
        platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
        simulator_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (platform, simulator_id),
        UNIQUE (platform, workspace_id)
      );
      CREATE INDEX IF NOT EXISTS idx_workspaces_archived_at ON workspaces(archived_at);
      CREATE INDEX IF NOT EXISTS idx_workspace_repositories_status ON workspace_repositories(status);
      CREATE INDEX IF NOT EXISTS idx_workspace_resources_order ON workspace_resources(workspace_id, sort_order);
    `)
  const workspaceRepositoryColumns = new Set(
    store.db
      .prepare('PRAGMA table_info(workspace_repositories)')
      .all()
      .map((column) => column.name)
  )
  if (!workspaceRepositoryColumns.has('branch_name')) {
    store.db.exec('ALTER TABLE workspace_repositories ADD COLUMN branch_name TEXT')
  }
  const workspaceColumns = new Set(
    store.db
      .prepare('PRAGMA table_info(workspaces)')
      .all()
      .map((column) => column.name)
  )
  if (!workspaceColumns.has('sort_order')) {
    store.db.exec('ALTER TABLE workspaces ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0')
    const rows = store.db
      .prepare(
        'SELECT id, archived_at FROM workspaces ORDER BY archived_at IS NOT NULL, updated_at DESC, id'
      )
      .all()
    store.transaction(() => {
      const update = store.db.prepare('UPDATE workspaces SET sort_order = ? WHERE id = ?')
      let activeOrder = 0
      let archivedOrder = 0
      for (const row of rows) {
        update.run(row.archived_at ? archivedOrder++ : activeOrder++, row.id)
      }
    })
  }
  store.db.exec(
    'CREATE INDEX IF NOT EXISTS idx_workspaces_sort_order ON workspaces(archived_at, sort_order)'
  )
  if (legacyPresent && schemaVersion !== '1') {
    migrateLegacyWorkspaces(store)
  }
  store.db
    .prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES ('workspace_schema_version', '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
    `)
    .run(now())
  if (!store.getSettings().workspace_root) {
    store.setWorkspaceRoot(workspaceRoot)
  }
}

function backupLegacyDatabase(store) {
  if (store.databasePath === ':memory:' || !existsSync(store.databasePath)) {
    return
  }
  store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${store.databasePath}.pre-workspace-${stamp}.backup`
  store.db.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`)
}

function migrateLegacyWorkspaces(store) {
  const requirements = store.db.prepare('SELECT * FROM requirements ORDER BY updated_at DESC').all()
  const links = tableExists(store.db, 'requirement_repositories')
    ? store.db
        .prepare(
          'SELECT * FROM requirement_repositories WHERE attached = 1 ORDER BY updated_at DESC'
        )
        .all()
    : []
  const linksByWorkspace = new Map()
  for (const link of links) {
    const current = linksByWorkspace.get(link.requirement_id) || []
    current.push(link)
    linksByWorkspace.set(link.requirement_id, current)
  }
  const rank = (item) => ({ in_progress: 3, todo: 2, completed: 1 })[item.work_stage] ?? 0
  const ordered = [...requirements].sort(
    (left, right) =>
      rank(right) - rank(left) || String(right.updated_at).localeCompare(String(left.updated_at))
  )
  const timestamp = now()
  store.db.exec('BEGIN IMMEDIATE')
  try {
    const insertWorkspace = store.db.prepare(`
        INSERT OR IGNORE INTO workspaces (
          id, name, branch_name, workspace_path, status, android_simulator, ios_simulator,
          simulator_error, agents_error, archived_at, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)
      `)
    const insertRepository = store.db.prepare(`
        INSERT OR IGNORE INTO workspace_repositories (
          workspace_id, repository_id, base_branch, worktree_path, base_commit,
          status, error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
    const insertResource = store.db.prepare(`
        INSERT INTO workspace_resources (id, workspace_id, name, url, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
    const insertLock = store.db.prepare(`
        INSERT INTO simulator_locks (platform, simulator_id, workspace_id, created_at) VALUES (?, ?, ?, ?)
      `)
    for (const [sortOrder, requirement] of ordered.entries()) {
      const repositories = linksByWorkspace.get(requirement.id) || []
      const androidSimulator =
        repositories.find((item) => item.android_simulator)?.android_simulator ?? null
      const iosSimulator = repositories.find((item) => item.ios_simulator)?.ios_simulator ?? null
      const repositoryFailed = repositories.some((item) => item.status === 'failed')
      const repositoryPending = repositories.some((item) =>
        ['pending', 'creating'].includes(item.status)
      )
      let status = requirement.archived_at
        ? 'archived'
        : repositoryFailed
          ? 'error'
          : repositoryPending
            ? 'creating'
            : 'ready'
      insertWorkspace.run(
        requirement.id,
        requirement.name,
        requirement.branch_name,
        requirement.workspace_path,
        status,
        androidSimulator,
        iosSimulator,
        requirement.archived_at,
        sortOrder,
        requirement.created_at,
        requirement.updated_at
      )
      for (const repository of repositories) {
        insertRepository.run(
          requirement.id,
          repository.repository_id,
          repository.base_branch,
          repository.worktree_path,
          repository.base_commit,
          repository.status,
          repository.error,
          repository.created_at,
          repository.updated_at
        )
      }
      const resources = [
        ['PRD', requirement.prd_url],
        ['Figma', requirement.figma_url],
        ['服务端技术方案', requirement.server_tech_url]
      ].filter(([, url]) => typeof url === 'string' && url.trim())
      resources.forEach(([name, url], index) =>
        insertResource.run(
          randomUUID(),
          requirement.id,
          name,
          url.trim(),
          index,
          timestamp,
          timestamp
        )
      )
      if (!requirement.archived_at) {
        const conflicts = []
        for (const [platform, simulator] of [
          ['android', androidSimulator],
          ['ios', iosSimulator]
        ]) {
          if (!simulator) {
            continue
          }
          try {
            insertLock.run(platform, simulator, requirement.id, timestamp)
          } catch {
            conflicts.push(
              `${platform === 'android' ? 'Android' : 'iOS'} 模拟器 ${simulator} 已由更高优先级 Workspace 锁定`
            )
          }
        }
        if (conflicts.length) {
          status = 'error'
          store.db
            .prepare("UPDATE workspaces SET status = 'error', simulator_error = ? WHERE id = ?")
            .run(conflicts.join('；'), requirement.id)
        }
      }
    }
    store.db.exec('COMMIT')
  } catch (error) {
    store.db.exec('ROLLBACK')
    throw error
  }
  store.db.exec('PRAGMA foreign_keys = OFF')
  try {
    store.db.exec('BEGIN IMMEDIATE')
    for (const table of LEGACY_TABLES) {
      if (tableExists(store.db, table)) {
        store.db.exec(`DROP TABLE ${table}`)
      }
    }
    store.db.exec('COMMIT')
  } catch (error) {
    store.db.exec('ROLLBACK')
    throw error
  } finally {
    store.db.exec('PRAGMA foreign_keys = ON')
  }
}

export function recoverInterruptedWork(store) {
  const timestamp = now()
  store.db
    .prepare(
      `UPDATE workspace_repositories SET status = 'failed', error = '上次创建过程被中断，请重试', updated_at = ? WHERE status = 'creating'`
    )
    .run(timestamp)
  store.db
    .prepare(`
      UPDATE workspaces SET status = 'error', updated_at = ?
      WHERE archived_at IS NULL AND EXISTS (
        SELECT 1 FROM workspace_repositories wr WHERE wr.workspace_id = workspaces.id AND wr.status = 'failed'
      )
    `)
    .run(timestamp)
}
