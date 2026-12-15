import { createHash } from 'node:crypto'
export const CONTEXT_PROTOCOL = 2
const hash = (value) => createHash('sha256').update(value).digest('hex')
const fingerprint = (value) => `v2:${hash(JSON.stringify(value))}`
const fail = (message, code = 'INVALID_CONTEXT') => {
  throw Object.assign(new Error(message), { code })
}
const pageNumber = (value, fallback, max) => {
  if (value === undefined || value === null || value === '') {
    return fallback
  }
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0 || n > max) {
    fail('分页或读取范围无效')
  }
  return n
}
// 此表和文件独立于 Work/Workspace 生命周期；无外键级联删除，不自动回收证据。
export class WorkContextStore {
  constructor(db, evidenceRoot) {
    this.db = db
    this.evidenceRoot = evidenceRoot
    db.exec(`CREATE TABLE IF NOT EXISTS work_context_current (
      work_item_id TEXT PRIMARY KEY, identifier TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, state_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS work_context_revisions (
      work_item_id TEXT NOT NULL, identifier TEXT NOT NULL, version INTEGER NOT NULL,
      created_at TEXT NOT NULL, actor_json TEXT NOT NULL, state_json TEXT NOT NULL,
      PRIMARY KEY (work_item_id, version)
    );`)
  }

  // 仅启动时在调用方事务内转换存量；正文和历史证据不做语义改写。
  upgradeStoredContexts() {
    const affected = this.db
      .prepare(`SELECT w.* FROM work_items w LEFT JOIN work_context_current c ON c.work_item_id=w.id
      WHERE c.work_item_id IS NULL OR json_extract(c.state_json, '$.mode') = 'legacy'`)
      .all()
    for (const table of ['work_context_current', 'work_context_revisions']) {
      this.db.exec(`UPDATE ${table} SET state_json=json_set(state_json, '$.mode', 'layered')
        WHERE json_extract(state_json, '$.mode')='legacy'`)
    }
    for (const row of affected) {
      const saved = this.db
        .prepare('SELECT state_json FROM work_context_current WHERE work_item_id=?')
        .get(row.id)
      const state = {
        ...(saved ? JSON.parse(saved.state_json) : { mode: 'layered', entries: [], documents: [] }),
        id: row.id,
        title: row.title,
        description: row.description || '',
        summary: row.current_context || ''
      }
      this.record(row, state, { actorType: 'system', reason: '统一分层结构，原文保留' })
      this.db.prepare('UPDATE work_items SET version=version+1 WHERE id=?').run(row.id)
      this.record({ ...row, version: row.version + 1 }, state, {
        actorType: 'system',
        reason: '统一分层结构，原文保留'
      })
    }
  }

  initialize(row) {
    this.record(
      row,
      {
        mode: 'layered',
        id: row.id,
        title: row.title,
        description: row.description || '',
        documents: []
      },
      { actorType: 'system', reason: '初始化分层上下文' }
    )
  }

  state(
    row,
    saved = this.db
      .prepare('SELECT state_json FROM work_context_current WHERE work_item_id = ?')
      .get(row.id)
  ) {
    if (!saved) {
      fail('缺少分层上下文记录，请检查数据库初始化', 'CONTEXT_NOT_INITIALIZED')
    }
    const state = JSON.parse(saved.state_json)
    if (state.mode !== 'layered') {
      fail('上下文结构未升级，请重启新版服务', 'CONTEXT_PROTOCOL_REQUIRED')
    }
    return { ...state, id: row.id, title: row.title, description: row.description || '' }
  }

  metadata(
    row,
    saved = this.db
      .prepare('SELECT revision, state_json FROM work_context_current WHERE work_item_id = ?')
      .get(row.id)
  ) {
    const state = this.state(row, saved ?? null)
    const fingerprints = this.fingerprints(state)
    return {
      protocolVersion: CONTEXT_PROTOCOL,
      mode: state.mode,
      revision: saved?.revision ?? row.version,
      fingerprint: fingerprints.all,
      requiredFingerprint: fingerprints.required
    }
  }

  fingerprints(state) {
    const parts = {
      identity: fingerprint([state.id, state.title]),
      requirement: fingerprint(state.description)
    }
    return {
      ...parts,
      all: fingerprint([state.mode, parts]),
      required: fingerprint([state.mode, parts.identity, parts.requirement])
    }
  }

  record(row, state = this.state(row), actor = {}) {
    const json = JSON.stringify(state)
    this.db
      .prepare('INSERT OR IGNORE INTO work_context_revisions VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        row.id,
        row.identifier,
        row.version,
        new Date().toISOString(),
        JSON.stringify(actor),
        json
      )
    this.db
      .prepare(`INSERT INTO work_context_current VALUES (?, ?, ?, ?)
      ON CONFLICT(work_item_id) DO UPDATE SET revision=excluded.revision, state_json=excluded.state_json`)
      .run(row.id, row.identifier, row.version, json)
  }

  read(row, id, options = {}) {
    const retained = this.db
      .prepare('SELECT * FROM work_context_current WHERE work_item_id = ? OR identifier = ?')
      .get(id, id)
    if (!row && !retained) {
      fail('没有可读取的上下文或留存记录')
    }
    const itemId = row?.id ?? retained.work_item_id
    let state = row ? this.state(row) : JSON.parse(retained.state_json)
    let revision = retained?.revision ?? row.version
    const currentRevision = revision
    if (options.version !== undefined && options.version !== null) {
      const saved = this.db
        .prepare('SELECT * FROM work_context_revisions WHERE work_item_id = ? AND version = ?')
        .get(itemId, pageNumber(options.version, 0, Number.MAX_SAFE_INTEGER))
      if (!saved) {
        fail('指定上下文版本不存在，请从历史目录选择版本')
      }
      state = JSON.parse(saved.state_json)
      revision = saved.version
    }
    const envelope = {
      protocolVersion: CONTEXT_PROTOCOL,
      id: itemId,
      identifier: row?.identifier ?? retained.identifier,
      title: state.title,
      version: row?.version ?? null,
      revision,
      archived: !row,
      historical: revision !== currentRevision,
      mode: state.mode,
      fingerprints: this.fingerprints(state)
    }
    const view = options.view || 'brief'
    const offset = pageNumber(options.offset, 0, Number.MAX_SAFE_INTEGER)
    const limit = pageNumber(options.limit, 20, 100)
    if (limit === 0) {
      fail('limit 必须大于零')
    }
    if (view === 'status') {
      return { ...envelope, complete: true }
    }
    if (view === 'brief') {
      return {
        ...envelope,
        requirement: state.description,
        complete: true,
        requirementCharacters: state.description.length
      }
    }
    if (view === 'history') {
      const all = this.db
        .prepare(
          'SELECT version, created_at AS createdAt, actor_json FROM work_context_revisions WHERE work_item_id = ? ORDER BY version DESC LIMIT ? OFFSET ?'
        )
        .all(itemId, limit + 1, offset)
      return {
        ...envelope,
        revisions: all
          .slice(0, limit)
          .map(({ actor_json, ...entry }) => ({ ...entry, actor: JSON.parse(actor_json) })),
        nextOffset: all.length > limit ? offset + limit : null,
        complete: all.length <= limit
      }
    }
    if (view === 'changes') {
      if (options.since === undefined || options.since === null) {
        fail('变化查询须提供明确 since 基线版本')
      }
      if (offset > 0) {
        if (options.version === undefined || options.version === null) {
          fail('变化续页须携带首页 revision 对应的 version，并保留原 since')
        }
        if (revision !== currentRevision) {
          fail('上下文已变化，请从 offset=0 重新读取变化并保留原 since 基线', 'CONTEXT_CHANGED')
        }
      }
      const baseline = this.db
        .prepare(
          'SELECT state_json FROM work_context_revisions WHERE work_item_id = ? AND version = ?'
        )
        .get(itemId, pageNumber(options.since, 0, revision))
      if (!baseline) {
        fail('基线版本不存在，请完整读取必读上下文')
      }
      const old = JSON.parse(baseline.state_json)
      const parts = this.fingerprints(state),
        previous = this.fingerprints(old)
      const changedParts = ['identity', 'requirement'].filter((key) => parts[key] !== previous[key])
      if (offset !== 0) {
        fail('需求变化不支持分页，请从 offset=0 读取')
      }
      return {
        ...envelope,
        since: Number(options.since),
        changedParts,
        bodyIncluded: true,
        ...(changedParts.includes('requirement') ? { requirement: state.description } : {}),
        nextOffset: null,
        complete: true,
        requirementReadRequired: changedParts.includes('requirement')
      }
    }
    let content
    if (view === 'requirement') {
      content = state.description
    } else {
      fail('未知上下文视图，资料读取已移除')
    }
    const length = pageNumber(options.length, 12000, 12000)
    if (!length) {
      fail('length 必须大于零')
    }
    if (offset > content.length) {
      fail('读取位置超出正文范围')
    }
    const end = Math.min(content.length, offset + length)
    return {
      ...envelope,
      content: content.slice(offset, end),
      offset,
      nextOffset: end < content.length ? end : null,
      totalCharacters: content.length,
      complete: end === content.length
    }
  }
}
