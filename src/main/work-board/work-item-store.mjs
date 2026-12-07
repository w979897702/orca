import { mapItem } from './work-item-row.mjs'
import {
  createItem,
  updateItem,
  moveItem,
  deleteItem,
  undoDeleteItem
} from './work-item-mutations.mjs'
import {
  listTodos,
  changeTodo,
  listTodoDrafts,
  listPendingTodoCreations,
  saveTodoDraft,
  deleteTodoDraft
} from './work-item-todos.mjs'
import { migrate } from './work-item-schema.mjs'
// 议题持久化模型适配自 chuspeeism/dashi-taskboard。
// 上游 commit：f29b4d1c8784137b481ee1b953bc173f7ea27c9a，许可证 Apache-2.0。
// 已改为任务中心本地 SQLite、Workspace/会话关联及分组排序模型。
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { WorkOperationBaselines } from './work-operation-baselines.mjs'
import { WorkContextStore } from './work-context-store.mjs'
import { DatabaseSync } from 'node:sqlite'
import { WORK_ITEM_STATUSES } from './work-item-statuses.mjs'
import { mergeWorkGroupNames } from '../../shared/work-items/work-group-order.ts'
export {
  WORK_ITEM_STATUSES,
  WORK_ITEM_PRIORITIES,
  WORK_ITEM_ASSIGNEES
} from './work-item-statuses.mjs'

const WORK_ITEM_PURGE_AFTER_MS = 24 * 60 * 60 * 1_000

function now() {
  return new Date().toISOString()
}

export class WorkItemStore {
  constructor({ databasePath, db = null, evidenceRoot = null } = {}) {
    this.databasePath = databasePath
    this.ownsConnection = !db
    if (!db && databasePath !== ':memory:') {
      mkdirSync(path.dirname(databasePath), { recursive: true })
    }
    this.db = db || new DatabaseSync(databasePath)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;')
    }
    migrate(this)
    this.contexts = new WorkContextStore(
      this.db,
      evidenceRoot ||
        (databasePath === ':memory:'
          ? mkdtempSync(path.join(os.tmpdir(), 'work-context-'))
          : path.join(path.dirname(databasePath), 'work-evidence'))
    )
    this.transaction(() => this.contexts.upgradeStoredContexts())
    this.transaction(() => {
      this.baselines = new WorkOperationBaselines(this.db)
    })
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

  nextIdentifier() {
    const row = this.db.prepare('SELECT next_value FROM work_item_sequence WHERE id = 1').get()
    const value = Number(row?.next_value || 1)
    this.db.prepare('UPDATE work_item_sequence SET next_value = ? WHERE id = 1').run(value + 1)
    return `WORK-${value}`
  }

  #purgeDeletedItems() {
    const cutoff = new Date(Date.now() - WORK_ITEM_PURGE_AFTER_MS).toISOString()
    this.transaction(() => {
      for (const row of this.db
        .prepare('SELECT * FROM work_items WHERE deleted_at IS NOT NULL AND deleted_at < ?')
        .all(cutoff)) {
        this.contexts.record(row)
      }
      this.db
        .prepare('DELETE FROM work_items WHERE deleted_at IS NOT NULL AND deleted_at < ?')
        .run(cutoff)
    })
  }

  itemRow(id, { includeDeleted = false } = {}) {
    return this.db
      .prepare(
        `SELECT * FROM work_items WHERE (id = ? OR identifier = ?) ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`
      )
      .get(id, id)
  }

  #threadIds(itemId) {
    return this.db
      .prepare(
        'SELECT thread_id FROM work_item_threads WHERE work_item_id = ? ORDER BY sort_order, thread_id'
      )
      .all(itemId)
      .map((row) => row.thread_id)
  }

  orderedItemIds(status, excludedId = null) {
    return this.db
      .prepare(
        `SELECT id FROM work_items WHERE status = ? AND deleted_at IS NULL AND (? IS NULL OR id <> ?) ORDER BY sort_order, created_at, id`
      )
      .all(status, excludedId, excludedId)
      .map((row) => row.id)
  }

  writeItemOrder(status, ids, timestamp = now(), changedItemId = null) {
    // 位次变化也使旧移动请求失效；不触碰未改变位置的记录或已更新的源版本。
    const statement = this.db
      .prepare(`UPDATE work_items SET status = ?, sort_order = ?, updated_at = ?,
      version = version + CASE WHEN id = ? THEN 0 ELSE 1 END
      WHERE id = ? AND (status <> ? OR sort_order <> ?)`)
    ids.forEach((id, index) =>
      statement.run(status, index, timestamp, changedItemId, id, status, index)
    )
  }

  ensureGroup(status, name) {
    if (
      this.db
        .prepare('SELECT 1 FROM work_item_groups WHERE status = ? AND group_key = ?')
        .get(status, JSON.stringify(name))
    ) {
      return
    }
    this.#writeGroupOrder(status, mergeWorkGroupNames(this.#groupNames(status), [name]))
  }

  #groupNames(status) {
    return this.db
      .prepare(
        'SELECT group_key FROM work_item_groups WHERE status = ? ORDER BY sort_order, group_key'
      )
      .all(status)
      .map((row) => JSON.parse(row.group_key))
  }

  #groupOrder(status) {
    return {
      names: this.#groupNames(status),
      version: Number(
        this.db.prepare('SELECT version FROM work_item_group_versions WHERE status = ?').get(status)
          .version
      )
    }
  }

  #writeGroupOrder(status, names) {
    const put = this.db.prepare(`
      INSERT INTO work_item_groups (status, group_key, sort_order) VALUES (?, ?, ?)
      ON CONFLICT (status, group_key) DO UPDATE SET sort_order = excluded.sort_order
      WHERE sort_order <> excluded.sort_order`)
    names.forEach((name, index) => put.run(status, JSON.stringify(name), index))
    this.db
      .prepare('UPDATE work_item_group_versions SET version = version + 1 WHERE status = ?')
      .run(status)
  }

  moveGroup({ status, groupName, beforeGroupName, projectedGroupNames = [], ifVersion }) {
    this.transaction(() => {
      const order = this.#groupOrder(status)
      if (order.version !== ifVersion) {
        const error = new Error('分组顺序已被更新，请刷新后重试')
        error.code = 'VERSION_CONFLICT'
        throw error
      }
      if (groupName === beforeGroupName) {
        return
      }
      // 落点前后的投影分组也要保存，否则下次按自然序补入时会把手动换位弹回。
      const missing = [...projectedGroupNames, groupName]
      if (beforeGroupName !== undefined) {
        missing.push(beforeGroupName)
      }
      const names = mergeWorkGroupNames(order.names, missing).filter((name) => name !== groupName)
      names.splice(
        beforeGroupName === undefined ? names.length : names.indexOf(beforeGroupName),
        0,
        groupName
      )
      if (names.every((name, index) => name === order.names[index])) {
        return
      }
      this.#writeGroupOrder(status, names)
    })
    return this.getSnapshot()
  }

  replaceThreadIds(itemId, threadIds) {
    this.db.prepare('DELETE FROM work_item_threads WHERE work_item_id = ?').run(itemId)
    const insert = this.db.prepare(
      'INSERT INTO work_item_threads (work_item_id, thread_id, sort_order) VALUES (?, ?, ?)'
    )
    threadIds.forEach((threadId, index) => insert.run(itemId, threadId, index))
  }

  attachThread(itemId, threadId) {
    if (!threadId) {
      return
    }
    const sortOrder = Number(
      this.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_item_threads WHERE work_item_id = ?'
        )
        .get(itemId).value
    )
    this.db
      .prepare(
        'INSERT OR IGNORE INTO work_item_threads (work_item_id, thread_id, sort_order) VALUES (?, ?, ?)'
      )
      .run(itemId, threadId, sortOrder)
  }

  assertVersion(row, ifVersion) {
    if (Number(row.version) !== Number(ifVersion)) {
      const error = new Error(`Work Item 已被更新，请重新读取 ${row.identifier}`)
      error.code = 'VERSION_CONFLICT'
      throw error
    }
  }

  #workspaceBinding(row) {
    if (!row.workspace_id) {
      return 'none'
    }
    const owner = this.db
      .prepare('SELECT work_item_id FROM work_item_workspace_owners WHERE workspace_id = ?')
      .get(row.workspace_id)
    return owner?.work_item_id === row.id ? 'exclusive' : 'legacy-shared'
  }

  #mapItem(row, threadIds = this.#threadIds(row.id)) {
    const item = mapItem(row, threadIds, this.#workspaceBinding(row))
    const summary = (id) => {
      const target = this.itemRow(id, { includeDeleted: true })
      return {
        id,
        identifier: target?.identifier || id,
        title: target?.title || '工作项已清理',
        status: target?.status || null,
        unavailable: !target || Boolean(target.deleted_at)
      }
    }
    const execution = this.db
      .prepare('SELECT binding_json FROM work_item_executions WHERE work_item_id = ?')
      .get(row.id)
    const savedBinding = execution?.binding_json ? JSON.parse(execution.binding_json) : null
    const bindings = Array.isArray(savedBinding) ? savedBinding : savedBinding ? [savedBinding] : []
    const contextLayer = this.contexts.metadata(row)
    const orcaSessions = this.db
      .prepare(`SELECT kind, session_id AS sessionId, worktree_id AS worktreeId, title, created_at AS createdAt
      FROM work_item_orca_sessions WHERE work_item_id = ? ORDER BY created_at DESC`)
      .all(row.id)
    const coordinator = this.db
      .prepare('SELECT session_key FROM work_item_orca_coordinators WHERE work_item_id=?')
      .get(row.id)
    const todos = this.db
      .prepare(
        'SELECT COUNT(*) AS total, COUNT(*) - COUNT(completed_at) AS pending FROM work_item_todos WHERE work_item_id = ?'
      )
      .get(row.id)
    return {
      ...item,
      ...(coordinator ? { orcaCoordinator: coordinator.session_key } : {}),
      ...(orcaSessions.length ? { orcaSessions } : {}),
      todoCount: Number(todos.pending),
      todoTotal: Number(todos.total),
      contentFingerprint: contextLayer.fingerprint,
      contextLayer,
      blockedBy: this.db
        .prepare(
          'SELECT dependency_id FROM work_item_dependencies WHERE work_item_id = ? ORDER BY dependency_id'
        )
        .all(row.id)
        .map((entry) => summary(entry.dependency_id)),
      blocks: this.db
        .prepare(
          'SELECT work_item_id FROM work_item_dependencies WHERE dependency_id = ? ORDER BY work_item_id'
        )
        .all(row.id)
        .map((entry) => summary(entry.work_item_id)),
      execution: { bindings, binding: bindings.length === 1 ? bindings[0] : null }
    }
  }

  replaceDependencies(itemId, ids) {
    const targets = [
      ...new Set(
        ids.map((id) => {
          const row = this.itemRow(id)
          // 已失联的既有边允许保留，不能借编辑其他字段静默移除门禁。
          if (
            !row &&
            !this.db
              .prepare(
                'SELECT 1 FROM work_item_dependencies WHERE work_item_id = ? AND dependency_id = ?'
              )
              .get(itemId, id)
          ) {
            throw new Error('依赖工作项不存在')
          }
          return row?.id || id
        })
      )
    ]
    for (const target of targets) {
      if (target === itemId) {
        throw new Error('工作项不能依赖自己')
      }
      const cycle = this.db
        .prepare(`WITH RECURSIVE ancestors(id) AS (
        SELECT dependency_id FROM work_item_dependencies WHERE work_item_id = ?
        UNION SELECT d.dependency_id FROM work_item_dependencies d JOIN ancestors a ON d.work_item_id = a.id
      ) SELECT 1 FROM ancestors WHERE id = ? LIMIT 1`)
        .get(target, itemId)
      if (cycle) {
        throw new Error('依赖关系会形成循环')
      }
    }
    this.db.prepare('DELETE FROM work_item_dependencies WHERE work_item_id = ?').run(itemId)
    const insert = this.db.prepare('INSERT INTO work_item_dependencies VALUES (?, ?)')
    targets.forEach((target) => insert.run(itemId, target))
  }

  assertDependencies(id) {
    const item = this.getItem(id)
    const pending = item.blockedBy.filter(
      (dependency) => dependency.unavailable || dependency.status !== 'done'
    )
    if (pending.length) {
      throw new Error(`前置依赖尚未完成：${pending.map((entry) => entry.identifier).join('、')}`)
    }
    return item
  }

  assertTodoCompletion(item, nextStatus, confirmedTodoIds) {
    if (nextStatus !== 'done' || item.status === 'done') {
      return
    }
    const pending = [
      ...this.listTodos(item.id)
        .filter((todo) => !todo.completedAt)
        .map((todo) => `${todo.id}:${todo.revision}`),
      ...this.listPendingTodoCreations(item.id).map((draft) => `draft:${draft.requestId}`)
    ].sort()
    if (!pending.length && confirmedTodoIds === undefined) {
      return
    }
    if (
      !Array.isArray(confirmedTodoIds) ||
      JSON.stringify([...confirmedTodoIds].sort()) !== JSON.stringify(pending)
    ) {
      const error = new Error('未完成待办已变化或尚未确认，请重新查看后确认完成')
      error.code = 'TODO_CONFIRMATION_REQUIRED'
      throw error
    }
  }

  assertAgentWrite(item, { actorType, threadId }, nextStatus) {
    if (actorType !== 'agent') {
      return
    }
    if (nextStatus === 'pending' || (item.status === 'pending' && nextStatus !== undefined)) {
      throw new Error('搁置只能由用户手动设置和恢复')
    }
    const { bindings } = this.getItem(item.id).execution
    const binding = bindings.find((entry) => entry.threadId === threadId)
    if (bindings.length && !binding) {
      throw new Error('请先领取并加入执行会话，再推进此工作项')
    }
    if (nextStatus === 'in_progress' && (item.status !== 'in_progress' || !binding)) {
      throw new Error('请先使用 taskctl issue claim 领取，不要通过改状态开始执行')
    }
    if (['in_review', 'done'].includes(nextStatus) && !binding) {
      throw new Error('工作项尚未由当前会话领取')
    }
  }

  assertOrcaSource(source) {
    if (source !== createHash('sha256').update(path.resolve(this.databasePath)).digest('hex')) {
      throw new Error('Work 数据源已变化')
    }
  }

  bindOrcaCoordinator(id, key) {
    const existing = this.db
      .prepare('SELECT session_key FROM work_item_orca_coordinators WHERE work_item_id=?')
      .get(id)
    if (existing?.session_key === key) {
      return
    }
    if (existing) {
      throw new Error('此 Work 已有主控，请刷新看板')
    }
    this.db
      .prepare('INSERT INTO work_item_orca_coordinators(work_item_id,session_key) VALUES(?,?)')
      .run(id, key)
  }

  linkOrcaSession(id, input, coordinator = false) {
    const { source, worktreeId, kind, sessionId, title } = input
    this.assertOrcaSource(source)
    if (
      !['chat', 'terminal'].includes(kind) ||
      typeof sessionId !== 'string' ||
      !/^[a-zA-Z0-9:_.-]{1,256}$/.test(sessionId) ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 512 ||
      typeof worktreeId !== 'string'
    ) {
      throw new Error('Orca 会话信息无效')
    }
    const parts = /^[a-f0-9-]{36}::(.+)$/.exec(worktreeId)
    if (!parts) {
      throw new Error('Orca 会话工作区无效')
    }
    this.transaction(() => {
      const owner = this.db
        .prepare(`SELECT w.workspace_path AS path FROM work_items i JOIN workspaces w ON w.id=i.workspace_id
        JOIN work_item_workspace_owners o ON o.workspace_id=w.id AND o.work_item_id=i.id WHERE i.id=? AND i.deleted_at IS NULL`)
        .get(id)
      const target = parts[1]
      if (
        !owner ||
        (target !== owner.path &&
          !(
            target.startsWith(owner.path) &&
            /^::workspace:[a-f0-9-]{36}$/.test(target.slice(owner.path.length))
          ))
      ) {
        throw new Error('Orca 会话不属于当前 Work 的专属目录')
      }
      this.db
        .prepare(`INSERT INTO work_item_orca_sessions(work_item_id,kind,session_id,worktree_id,title,created_at)
        VALUES(?,?,?,?,?,?) ON CONFLICT(work_item_id,kind,session_id) DO NOTHING`)
        .run(id, kind, sessionId, worktreeId, title.trim(), now())
      if (coordinator) {
        this.bindOrcaCoordinator(id, `orca:${kind}:${sessionId}`)
      }
    })
  }

  assertWorkspaceVersion(id, ifVersion) {
    const row = this.itemRow(id)
    if (!row) {
      throw new Error('Work Item 不存在')
    }
    this.assertVersion(row, ifVersion)
    return this.getItem(row.id)
  }

  bindCreatedWorkspace(id, workspaceId, { ifVersion }) {
    // 在 Workspace 的同连接创建事务中调用；保存点使绑定失败时两层操作均可安全回滚。
    this.db.exec('SAVEPOINT work_item_workspace_binding')
    try {
      const item = this.itemRow(id)
      if (!item) {
        throw new Error('Work Item 不存在')
      }
      this.assertVersion(item, ifVersion)
      if (this.#workspaceBinding(item) === 'exclusive') {
        throw new Error('工作项已有专属 Workspace，请重新读取并复用')
      }
      this.db
        .prepare(
          'INSERT INTO work_item_workspace_owners (workspace_id, work_item_id) VALUES (?, ?)'
        )
        .run(workspaceId, item.id)
      this.db
        .prepare(
          'UPDATE work_items SET workspace_id = ?, version = version + 1, updated_at = ? WHERE id = ?'
        )
        .run(workspaceId, now(), item.id)
      this.db.exec('RELEASE work_item_workspace_binding')
    } catch (error) {
      this.db.exec('ROLLBACK TO work_item_workspace_binding; RELEASE work_item_workspace_binding')
      throw error
    }
    return this.getItem(id)
  }

  getSnapshot() {
    this.#purgeDeletedItems()
    const threadIdsByItem = new Map()
    for (const row of this.db
      .prepare(
        'SELECT work_item_id, thread_id FROM work_item_threads ORDER BY work_item_id, sort_order, thread_id'
      )
      .all()) {
      const threadIds = threadIdsByItem.get(row.work_item_id) || []
      threadIds.push(row.thread_id)
      threadIdsByItem.set(row.work_item_id, threadIds)
    }
    const items = this.db
      .prepare(`
      SELECT * FROM work_items WHERE deleted_at IS NULL
      ORDER BY CASE status WHEN 'todo' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'in_review' THEN 2 WHEN 'pending' THEN 3 WHEN 'done' THEN 4 ELSE 5 END,
        sort_order, created_at, id
    `)
      .all()
      .map((row) => this.#mapItem(row, threadIdsByItem.get(row.id) || []))
    return {
      items,
      groupOrders: Object.fromEntries(
        WORK_ITEM_STATUSES.map((status) => [status, this.#groupOrder(status)])
      ),
      counts: Object.fromEntries(
        WORK_ITEM_STATUSES.map((status) => [
          status,
          items.filter((item) => item.status === status).length
        ])
      ),
      activeCount: items.filter((item) => !['done', 'canceled'].includes(item.status)).length
    }
  }

  getItem(id) {
    const row = this.itemRow(id)
    if (!row) {
      throw new Error('Work Item 不存在')
    }
    return this.#mapItem(row)
  }

  listTodos(...args) {
    return listTodos(this, ...args)
  }

  changeTodo(...args) {
    return changeTodo(this, ...args)
  }

  listTodoDrafts(...args) {
    return listTodoDrafts(this, ...args)
  }

  listPendingTodoCreations(...args) {
    return listPendingTodoCreations(this, ...args)
  }

  saveTodoDraft(...args) {
    return saveTodoDraft(this, ...args)
  }

  deleteTodoDraft(...args) {
    return deleteTodoDraft(this, ...args)
  }

  readContext(id, options = {}) {
    // 正文和已读基线在同一事务中取得，避免并发写入造成未读内容被确认。
    return this.transaction(() => {
      const row = this.itemRow(id)
      const result = this.contexts.read(row, id, options)
      if (!row) {
        return { ...result, current: null }
      }
      const item = this.#mapItem(row)
      const operationContext =
        [undefined, 'brief', 'changes'].includes(options.view) && !options.version
          ? { baseline: this.baselines.baseline(row, this.contexts) }
          : {}
      return {
        ...result,
        ...operationContext,
        current: {
          status: item.status,
          version: item.version,
          workspaceBinding: item.workspaceBinding,
          blockedBy: item.blockedBy,
          execution: {
            bindingScope: 'caller',
            callerThreadId: options.callerThreadId || null,
            bindingCount: item.execution.bindings.length,
            binding:
              item.execution.bindings.find((entry) => entry.threadId === options.callerThreadId) ||
              null
          }
        }
      }
    })
  }

  createItem(...args) {
    return createItem(this, ...args)
  }

  updateItem(...args) {
    return updateItem(this, ...args)
  }

  moveItem(...args) {
    return moveItem(this, ...args)
  }

  assertOperationBaseline(
    id,
    baseline,
    fields = [
      'title',
      'description',
      'workspaceId',
      'workspace',
      'blockedByIds',
      'status',
      'assignee'
    ]
  ) {
    const row = this.itemRow(id)
    if (!row) {
      throw new Error('Work Item 不存在')
    }
    this.baselines.check(row, this.contexts, baseline, fields)
    return this.getItem(id)
  }

  deleteItem(...args) {
    return deleteItem(this, ...args)
  }

  undoDeleteItem(...args) {
    return undoDeleteItem(this, ...args)
  }

  close() {
    if (this.ownsConnection) {
      this.db.close()
    }
  }
}
