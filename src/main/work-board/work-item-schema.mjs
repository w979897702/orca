import { WORK_ITEM_STATUSES } from './work-item-statuses.mjs'
const now = () => new Date().toISOString()
const workflowPresetColumn =
  "workflow_preset TEXT NOT NULL DEFAULT 'standard' CHECK (workflow_preset IN ('standard', 'quick_fix'))"
const crossReviewModeColumn =
  "cross_review_mode TEXT NOT NULL DEFAULT 'auto' CHECK (cross_review_mode IN ('auto', 'required', 'off'))"
const workflowStagesColumn = "workflow_stages_json TEXT NOT NULL DEFAULT '{}'"
function legacyDescription(row) {
  return [
    row.next_action ? `## 下一步\n\n${row.next_action}` : null,
    row.acceptance_criteria ? `## 验收标准\n\n${row.acceptance_criteria}` : null,
    row.acceptance_evidence ? `## 验收证据\n\n${row.acceptance_evidence}` : null
  ]
    .filter(Boolean)
    .join('\n\n')
}

function createCurrentSchema(store) {
  store.db.exec(`
      CREATE TABLE IF NOT EXISTS work_items (
        id TEXT PRIMARY KEY,
        identifier TEXT UNIQUE,
        legacy_todo_id TEXT UNIQUE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        current_context TEXT NOT NULL DEFAULT '',
        context_updated_at TEXT,
        context_thread_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'in_review', 'pending', 'done', 'canceled')),
        priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
        assignee TEXT NOT NULL DEFAULT 'user' CHECK (assignee IN ('user', 'agent')),
        ${workflowPresetColumn},
        ${crossReviewModeColumn},
        ${workflowStagesColumn},
        group_name TEXT,
        workspace_id TEXT,
        sort_order INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        completed_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_item_todos (
        id TEXT PRIMARY KEY,
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_thread_id TEXT,
        completed_at TEXT,
        completed_by TEXT,
        completed_thread_id TEXT,
        revision INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_work_item_todos_order ON work_item_todos(work_item_id, created_at, id);
      CREATE TABLE IF NOT EXISTS work_item_todo_creations (
        request_id TEXT PRIMARY KEY,
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        fingerprint TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_item_todo_drafts (
        request_id TEXT PRIMARY KEY,
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        created_by TEXT NOT NULL DEFAULT 'user',
        created_thread_id TEXT
      );
      CREATE TABLE IF NOT EXISTS work_item_todo_cancellations (
        request_id TEXT PRIMARY KEY,
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_work_item_todo_drafts ON work_item_todo_drafts(work_item_id, created_at);
      CREATE TABLE IF NOT EXISTS work_item_threads (
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        PRIMARY KEY (work_item_id, thread_id)
      );
      CREATE TABLE IF NOT EXISTS work_item_legacy_todos (
        legacy_todo_id TEXT PRIMARY KEY,
        migrated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_item_sequence (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        next_value INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO work_item_sequence (id, next_value) VALUES (1, 1);
      CREATE TABLE IF NOT EXISTS work_item_groups (
        status TEXT NOT NULL,
        group_key TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        PRIMARY KEY (status, group_key)
      );
      CREATE TABLE IF NOT EXISTS work_item_group_versions (
        status TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS work_item_workspace_owners (
        workspace_id TEXT PRIMARY KEY,
        work_item_id TEXT UNIQUE
      );
      CREATE TABLE IF NOT EXISTS work_item_dependencies (
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        dependency_id TEXT NOT NULL,
        PRIMARY KEY (work_item_id, dependency_id)
      );
      CREATE TABLE IF NOT EXISTS work_item_orca_coordinators (
        work_item_id TEXT PRIMARY KEY REFERENCES work_items(id) ON DELETE CASCADE,
        session_key TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS work_item_orca_sessions (
        work_item_id TEXT NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('chat','terminal')), session_id TEXT NOT NULL,
        worktree_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(work_item_id, kind, session_id)
      );
      CREATE TABLE IF NOT EXISTS work_item_executions (
        work_item_id TEXT PRIMARY KEY REFERENCES work_items(id) ON DELETE CASCADE,
        binding_json TEXT,
        dispatch_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_work_items_order ON work_items(status, deleted_at, sort_order, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_work_items_workspace ON work_items(workspace_id) WHERE workspace_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_work_item_threads_thread ON work_item_threads(thread_id);
      INSERT OR IGNORE INTO work_item_legacy_todos (legacy_todo_id, migrated_at)
        SELECT legacy_todo_id, updated_at FROM work_items WHERE legacy_todo_id IS NOT NULL;
    `)
}

function migrateLegacyWorkItems(store) {
  const table = store.db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'work_items'")
    .get()
  if (!table) {
    return
  }
  const columns = new Set(
    store.db
      .prepare('PRAGMA table_info(work_items)')
      .all()
      .map((column) => column.name)
  )
  if (
    columns.has('identifier') &&
    columns.has('description') &&
    columns.has('assignee') &&
    columns.has('version')
  ) {
    return
  }
  const oldRows = store.db.prepare('SELECT * FROM work_items ORDER BY created_at, id').all()
  const oldThreads = store.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'work_item_threads'")
    .get()
    ? store.db
        .prepare('SELECT * FROM work_item_threads ORDER BY work_item_id, sort_order, thread_id')
        .all()
    : []
  store.db.exec('PRAGMA foreign_keys = OFF;')
  store.transaction(() => {
    store.db.exec(
      'DROP TABLE IF EXISTS work_item_threads; ALTER TABLE work_items RENAME TO work_items_before_dashi;'
    )
    createCurrentSchema(store)
    const insert = store.db.prepare(`
        INSERT INTO work_items (
          id, identifier, legacy_todo_id, title, description, status, priority, assignee,
          group_name, workspace_id, sort_order, version, completed_at, deleted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?, ?, ?, 1, ?, ?, ?, ?)
      `)
    oldRows.forEach((row, index) => {
      const blocked = (row.status === 'blocked' || row.blocked) && row.status !== 'done'
      const status =
        row.status === 'verify' || blocked
          ? 'in_review'
          : row.status === 'backlog'
            ? 'todo'
            : row.status
      insert.run(
        row.id,
        `WORK-${index + 1}`,
        row.legacy_todo_id,
        row.title,
        legacyDescription(row),
        status,
        row.priority,
        row.group_name,
        row.workspace_id,
        row.sort_order,
        row.completed_at,
        row.deleted_at,
        row.created_at,
        row.updated_at
      )
    })
    const insertThread = store.db.prepare(
      'INSERT INTO work_item_threads (work_item_id, thread_id, sort_order) VALUES (?, ?, ?)'
    )
    oldThreads.forEach((row) => insertThread.run(row.work_item_id, row.thread_id, row.sort_order))
    store.db
      .prepare('UPDATE work_item_sequence SET next_value = ? WHERE id = 1')
      .run(oldRows.length + 1)
    store.db.exec('DROP TABLE work_items_before_dashi;')
  })
  store.db.exec('PRAGMA foreign_keys = ON;')
}

function migrateWorkItemStatuses(store) {
  const table = store.db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'work_items'")
    .get()
  if (table?.sql?.includes("'pending'") && !table.sql.includes("'blocked'")) {
    return
  }
  const reviewTail = Number(
    store.db
      .prepare(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_items WHERE status = 'in_review'"
      )
      .get().value
  )
  const todoTail = Number(
    store.db
      .prepare(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_items WHERE status = 'todo'"
      )
      .get().value
  )
  store.db.exec('PRAGMA foreign_keys = OFF;')
  try {
    store.transaction(() => {
      store.db.exec(`
          CREATE TABLE work_items_status_migration (
            id TEXT PRIMARY KEY,
            identifier TEXT UNIQUE,
            legacy_todo_id TEXT UNIQUE,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'in_review', 'pending', 'done', 'canceled')),
            priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'urgent', 'high', 'medium', 'low')),
            assignee TEXT NOT NULL DEFAULT 'user' CHECK (assignee IN ('user', 'agent')),
            group_name TEXT,
            workspace_id TEXT,
            sort_order INTEGER NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            completed_at TEXT,
            deleted_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
        `)
      store.db
        .prepare(`
          INSERT INTO work_items_status_migration (
            id, identifier, legacy_todo_id, title, description, status, priority, assignee,
            group_name, workspace_id, sort_order, version, completed_at, deleted_at, created_at, updated_at
          )
          SELECT id, identifier, legacy_todo_id, title, description,
            CASE status WHEN 'blocked' THEN 'in_review' WHEN 'backlog' THEN 'todo' ELSE status END,
            priority, assignee, group_name, workspace_id,
            CASE status WHEN 'blocked' THEN ? + sort_order WHEN 'backlog' THEN ? + sort_order ELSE sort_order END,
            version + CASE WHEN status IN ('blocked', 'backlog') THEN 1 ELSE 0 END,
            completed_at, deleted_at, created_at, updated_at
          FROM work_items
        `)
        .run(reviewTail, todoTail)
      store.db.exec(`
          DROP TABLE work_items;
          ALTER TABLE work_items_status_migration RENAME TO work_items;
          CREATE INDEX idx_work_items_order ON work_items(status, deleted_at, sort_order, created_at, id);
          CREATE INDEX idx_work_items_workspace ON work_items(workspace_id) WHERE workspace_id IS NOT NULL;
        `)
      // 全库仍可能保留已退役业务表的历史外键异常；本迁移只对它实际重建的父表负责。
      const violations = store.db
        .prepare('PRAGMA foreign_key_check')
        .all()
        .filter((violation) => violation.parent === 'work_items')
      if (violations.length) {
        throw new Error('Work Item 状态迁移未通过外键完整性检查')
      }
    })
  } finally {
    store.db.exec('PRAGMA foreign_keys = ON;')
  }
}

function removeReviewKind(store) {
  const columns = store.db.prepare('PRAGMA table_info(work_items)').all()
  if (columns.some((column) => column.name === 'review_kind')) {
    store.db.exec('ALTER TABLE work_items DROP COLUMN review_kind')
  }
}

function migrateWorkflowPreset(store) {
  store.transaction(() => {
    const columns = store.db.prepare('PRAGMA table_info(work_items)').all()
    if (!columns.some((column) => column.name === 'workflow_stages_json')) {
      store.db.exec(`ALTER TABLE work_items ADD COLUMN ${workflowStagesColumn}`)
    }
    if (!columns.some((column) => column.name === 'workflow_preset')) {
      store.db.exec(`ALTER TABLE work_items ADD COLUMN ${workflowPresetColumn}`)
    }
    if (!columns.some((column) => column.name === 'cross_review_mode')) {
      store.db.exec(`ALTER TABLE work_items ADD COLUMN ${crossReviewModeColumn}`)
    }
  })
}

function migrateCurrentContext(store) {
  const columns = new Set(
    store.db
      .prepare('PRAGMA table_info(work_items)')
      .all()
      .map((column) => column.name)
  )
  if (!columns.has('current_context')) {
    store.db.exec("ALTER TABLE work_items ADD COLUMN current_context TEXT NOT NULL DEFAULT ''")
  }
  if (!columns.has('context_updated_at')) {
    store.db.exec('ALTER TABLE work_items ADD COLUMN context_updated_at TEXT')
  }
  if (!columns.has('context_thread_id')) {
    store.db.exec('ALTER TABLE work_items ADD COLUMN context_thread_id TEXT')
  }
  // 评论已由根 AGENTS.md 的覆盖式当前上下文取代；明确永久删除历史表及索引。
  store.db.exec('DROP TABLE IF EXISTS work_item_comments')
}

export function migrate(store) {
  migrateLegacyWorkItems(store)
  createCurrentSchema(store)
  const draftColumns = new Set(
    store.db
      .prepare('PRAGMA table_info(work_item_todo_drafts)')
      .all()
      .map((column) => column.name)
  )
  if (!draftColumns.has('created_by')) {
    store.db.exec(
      "ALTER TABLE work_item_todo_drafts ADD COLUMN created_by TEXT NOT NULL DEFAULT 'user'"
    )
  }
  if (!draftColumns.has('created_thread_id')) {
    store.db.exec('ALTER TABLE work_item_todo_drafts ADD COLUMN created_thread_id TEXT')
  }
  migrateWorkItemStatuses(store)
  migrateWorkflowPreset(store)
  removeReviewKind(store)
  migrateCurrentContext(store)
  migratePendingStates(store)
  backfillIdentifiers(store)
  migrateLegacyTodos(store)
  store.transaction(() => {
    for (const status of WORK_ITEM_STATUSES) {
      store.db
        .prepare('INSERT OR IGNORE INTO work_item_group_versions (status) VALUES (?)')
        .run(status)
    }
    const blockedGroups = store.db
      .prepare(
        "SELECT group_key FROM work_item_groups WHERE status = 'blocked' ORDER BY sort_order, group_key"
      )
      .all()
    for (const group of blockedGroups) {
      store.ensureGroup('in_review', JSON.parse(group.group_key))
    }
    store.db.exec(
      "DELETE FROM work_item_groups WHERE status = 'blocked'; DELETE FROM work_item_group_versions WHERE status = 'blocked';"
    )
    migrateBacklog(store)
    for (const status of WORK_ITEM_STATUSES) {
      const names = store.db
        .prepare(
          'SELECT DISTINCT group_name FROM work_items WHERE status = ? AND deleted_at IS NULL'
        )
        .all(status)
        .map((row) => row.group_name)
        .sort((left, right) =>
          left === null ? 1 : right === null ? -1 : left.localeCompare(right, 'zh-CN')
        )
      for (const name of names) {
        store.ensureGroup(status, name)
      }
    }
    // 共享标记一旦写入就不重新分配；包含软删除项，避免撤销或后续清理改变环境归属。
    store.db.exec(`INSERT OR IGNORE INTO work_item_workspace_owners (workspace_id, work_item_id)
        SELECT workspace_id, CASE WHEN COUNT(*) = 1 THEN MIN(id) ELSE NULL END
        FROM work_items WHERE workspace_id IS NOT NULL GROUP BY workspace_id;`)
  })
}

function migratePendingStates(store) {
  store.db.exec(`
      CREATE TABLE IF NOT EXISTS work_item_pending_states (
        work_item_id TEXT PRIMARY KEY REFERENCES work_items(id) ON DELETE CASCADE,
        pending_since TEXT NOT NULL
      );
      INSERT OR IGNORE INTO work_item_pending_states (work_item_id, pending_since)
        SELECT id, updated_at FROM work_items WHERE status = 'pending';
      CREATE TRIGGER IF NOT EXISTS work_item_pending_insert AFTER INSERT ON work_items
        WHEN NEW.status = 'pending'
        BEGIN
          INSERT OR REPLACE INTO work_item_pending_states VALUES (NEW.id, NEW.updated_at);
        END;
      CREATE TRIGGER IF NOT EXISTS work_item_pending_enter AFTER UPDATE OF status ON work_items
        WHEN NEW.status = 'pending' AND OLD.status <> 'pending'
        BEGIN
          INSERT OR REPLACE INTO work_item_pending_states VALUES (NEW.id, NEW.updated_at);
        END;
      CREATE TRIGGER IF NOT EXISTS work_item_pending_leave AFTER UPDATE OF status ON work_items
        WHEN NEW.status <> 'pending'
        BEGIN
          DELETE FROM work_item_pending_states WHERE work_item_id = NEW.id;
        END;
    `)
}

function migrateBacklog(store) {
  // 已有待处理和分组顺序优先；旧列只追加，软删除项也迁移以保证撤销后不会恢复已移除状态。
  const groups = store.db
    .prepare(
      "SELECT group_key FROM work_item_groups WHERE status = 'backlog' ORDER BY sort_order, group_key"
    )
    .all()
  for (const group of groups) {
    store.ensureGroup('todo', JSON.parse(group.group_key))
  }
  const rows = store.db
    .prepare(
      "SELECT id, group_name, deleted_at FROM work_items WHERE status = 'backlog' ORDER BY sort_order, created_at, id"
    )
    .all()
  let nextOrder = Number(
    store.db
      .prepare(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_items WHERE status = 'todo'"
      )
      .get().value
  )
  const update = store.db.prepare(
    "UPDATE work_items SET status = 'todo', sort_order = ?, version = version + 1 WHERE id = ?"
  )
  for (const row of rows) {
    update.run(nextOrder++, row.id)
    if (row.deleted_at === null) {
      store.ensureGroup('todo', row.group_name)
    }
  }
  store.db.exec(
    "DELETE FROM work_item_groups WHERE status = 'backlog'; DELETE FROM work_item_group_versions WHERE status = 'backlog';"
  )
}

function backfillIdentifiers(store) {
  const rows = store.db
    .prepare('SELECT id FROM work_items WHERE identifier IS NULL ORDER BY created_at, id')
    .all()
  if (!rows.length) {
    return
  }
  store.transaction(() => {
    const update = store.db.prepare('UPDATE work_items SET identifier = ? WHERE id = ?')
    for (const row of rows) {
      update.run(store.nextIdentifier(), row.id)
    }
  })
}

function migrateLegacyTodos(store) {
  const hasTodoItems = store.db
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'todo_items'")
    .get()
  if (!hasTodoItems) {
    return
  }
  const hasTodoGroups = store.db
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'todo_groups'")
    .get()
  const groupProjection = hasTodoGroups ? 'LEFT JOIN todo_groups g ON g.id = i.group_id' : ''
  const groupName = hasTodoGroups ? 'g.name AS group_name' : 'NULL AS group_name'
  const rows = store.db
    .prepare(`
      SELECT i.*, ${groupName} FROM todo_items i ${groupProjection}
      WHERE NOT EXISTS (SELECT 1 FROM work_item_legacy_todos migrated WHERE migrated.legacy_todo_id = i.id)
      ORDER BY i.completed, i.group_id, i.sort_order, i.created_at, i.id
    `)
    .all()
  if (!rows.length) {
    return
  }
  store.transaction(() => {
    const nextOrder = new Map(
      WORK_ITEM_STATUSES.map((status) => [
        status,
        Number(
          store.db
            .prepare(`
        SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_items WHERE status = ? AND deleted_at IS NULL
      `)
            .get(status).value
        )
      ])
    )
    const insert = store.db.prepare(`
        INSERT OR IGNORE INTO work_items (
          id, identifier, legacy_todo_id, title, description, status, priority, assignee,
          group_name, workspace_id, sort_order, version, completed_at, deleted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', ?, 'none', 'user', ?, NULL, ?, 1, ?, ?, ?, ?)
      `)
    const markMigrated = store.db.prepare(
      'INSERT OR IGNORE INTO work_item_legacy_todos (legacy_todo_id, migrated_at) VALUES (?, ?)'
    )
    for (const row of rows) {
      const status = row.completed ? 'done' : 'todo'
      const sortOrder = nextOrder.get(status) ?? 0
      const result = insert.run(
        `legacy-todo:${row.id}`,
        store.nextIdentifier(),
        row.id,
        row.title,
        status,
        row.group_name === '未分组' ? null : row.group_name,
        sortOrder,
        row.completed_at,
        row.deleted_at,
        row.created_at,
        row.updated_at
      )
      if (Number(result.changes)) {
        nextOrder.set(status, sortOrder + 1)
      }
      markMigrated.run(row.id, now())
    }
  })
}
