import { createHash } from 'node:crypto'
const now = () => new Date().toISOString()

export function listTodos(store, id) {
  const item = store.itemRow(id)
  if (!item) {
    throw new Error('Work Item 不存在')
  }
  return store.db
    .prepare('SELECT * FROM work_item_todos WHERE work_item_id = ? ORDER BY created_at, rowid')
    .all(item.id)
    .map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      createdAt: row.created_at,
      createdBy: row.created_by,
      createdThreadId: row.created_thread_id,
      completedAt: row.completed_at,
      completedBy: row.completed_by,
      completedThreadId: row.completed_thread_id,
      revision: Number(row.revision)
    }))
}

export function changeTodo(store, id, action, input, { actorType = 'user', threadId = null } = {}) {
  return store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    if (actorType !== 'user') {
      throw Object.assign(new Error('待办仅支持用户手动管理'), { code: 'TODO_MANUAL_ONLY' })
    }
    const timestamp = now()
    let creationStatus
    if (action === 'create') {
      const originThreadId = threadId
      const fingerprint = createHash('sha256')
        .update(
          JSON.stringify([item.id, input.title, input.description, actorType, originThreadId])
        )
        .digest('hex')
      const receipt = store.db
        .prepare(
          'SELECT work_item_id, fingerprint FROM work_item_todo_creations WHERE request_id = ?'
        )
        .get(input.requestId)
      const canceled = store.db
        .prepare('SELECT work_item_id FROM work_item_todo_cancellations WHERE request_id = ?')
        .get(input.requestId)
      if (canceled && canceled.work_item_id !== item.id) {
        throw new Error('新增请求属于其他工作项')
      }
      if (receipt && (receipt.work_item_id !== item.id || receipt.fingerprint !== fingerprint)) {
        const error = new Error('新增请求已使用其他内容，请核对原待办后重新新建')
        error.code = 'TODO_REQUEST_CONFLICT'
        throw error
      }
      creationStatus = receipt
        ? store.db
            .prepare('SELECT 1 FROM work_item_todos WHERE id = ? AND work_item_id = ?')
            .get(input.requestId, item.id)
          ? 'replayed'
          : 'deleted'
        : canceled
          ? 'canceled'
          : 'created'
      if (creationStatus === 'created') {
        const draft = store.db
          .prepare('SELECT * FROM work_item_todo_drafts WHERE request_id = ? AND work_item_id = ?')
          .get(input.requestId, item.id)
        if (
          !draft ||
          draft.title !== input.title ||
          draft.description !== input.description ||
          draft.created_by !== actorType ||
          draft.created_thread_id !== originThreadId
        ) {
          const error = new Error('新增请求尚未登记或内容不匹配，请先登记并核对')
          error.code = 'TODO_REGISTRATION_REQUIRED'
          throw error
        }
        store.db
          .prepare(
            'INSERT INTO work_item_todos (id, work_item_id, title, description, created_at, created_by, created_thread_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(
            input.requestId,
            item.id,
            input.title,
            input.description,
            timestamp,
            actorType,
            originThreadId
          )
        store.db
          .prepare(
            'INSERT INTO work_item_todo_creations (request_id, work_item_id, fingerprint) VALUES (?, ?, ?)'
          )
          .run(input.requestId, item.id, fingerprint)
      }
    } else {
      const todo = store.db
        .prepare('SELECT * FROM work_item_todos WHERE id = ? AND work_item_id = ?')
        .get(input.todoId, item.id)
      if (!todo) {
        const error = new Error('待办已被删除，请核对后处理草稿')
        error.code = 'TODO_NOT_FOUND'
        throw error
      }
      if (Number(todo.revision) !== input.ifRevision) {
        const error = new Error('待办已被更新，请刷新后重试')
        error.code = 'VERSION_CONFLICT'
        throw error
      }
      if (action === 'delete') {
        store.db.prepare('DELETE FROM work_item_todos WHERE id = ?').run(todo.id)
      } else if (action === 'update') {
        store.db
          .prepare(
            'UPDATE work_item_todos SET title = ?, description = ?, revision = revision + 1 WHERE id = ?'
          )
          .run(input.title ?? todo.title, input.description ?? todo.description, todo.id)
      } else if (action === 'complete') {
        store.db
          .prepare(
            'UPDATE work_item_todos SET completed_at = ?, completed_by = ?, completed_thread_id = ?, revision = revision + 1 WHERE id = ?'
          )
          .run(timestamp, actorType, threadId, todo.id)
      } else if (action === 'reopen') {
        store.db
          .prepare(
            'UPDATE work_item_todos SET completed_at = NULL, completed_by = NULL, completed_thread_id = NULL, revision = revision + 1 WHERE id = ?'
          )
          .run(todo.id)
      } else {
        throw new Error('待办操作无效')
      }
    }
    return { todos: listTodos(store, item.id), ...(creationStatus && { creationStatus }) }
  })
}

export function listTodoDrafts(store, id) {
  const item = store.itemRow(id)
  if (!item) {
    throw new Error('Work Item 不存在')
  }
  return store.db
    .prepare(
      'SELECT request_id, title, description, created_by, created_thread_id FROM work_item_todo_drafts WHERE work_item_id = ? ORDER BY created_at, rowid'
    )
    .all(item.id)
    .map((row) => ({
      requestId: row.request_id,
      title: row.title,
      description: row.description,
      createdBy: row.created_by,
      createdThreadId: row.created_thread_id
    }))
}

export function listPendingTodoCreations(store, id) {
  return listTodoDrafts(store, id).filter(
    (draft) =>
      !store.db
        .prepare('SELECT 1 FROM work_item_todo_creations WHERE request_id = ?')
        .get(draft.requestId)
  )
}

export function saveTodoDraft(store, id, draft, { actorType = 'user', threadId = null } = {}) {
  return store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    if (actorType !== 'user') {
      throw Object.assign(new Error('待办仅支持用户手动管理'), { code: 'TODO_MANUAL_ONLY' })
    }
    const canceled = store.db
      .prepare('SELECT work_item_id FROM work_item_todo_cancellations WHERE request_id = ?')
      .get(draft.requestId)
    if (canceled) {
      const error = new Error('此新增请求已放弃，不能再次提交')
      error.code = 'TODO_REQUEST_CANCELED'
      throw error
    }
    const originThreadId = threadId
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([item.id, draft.title, draft.description, actorType, originThreadId]))
      .digest('hex')
    const receipt = store.db
      .prepare(
        'SELECT work_item_id, fingerprint FROM work_item_todo_creations WHERE request_id = ?'
      )
      .get(draft.requestId)
    if (receipt && (receipt.work_item_id !== item.id || receipt.fingerprint !== fingerprint)) {
      const error = new Error('该请求已使用其他内容，请先核对原请求')
      error.code = 'TODO_REQUEST_CONFLICT'
      throw error
    }
    const prior = store.db
      .prepare(
        'SELECT work_item_id, title, description, created_by, created_thread_id FROM work_item_todo_drafts WHERE request_id = ?'
      )
      .get(draft.requestId)
    if (
      prior &&
      (prior.work_item_id !== item.id ||
        prior.title !== draft.title ||
        prior.description !== draft.description ||
        prior.created_by !== actorType ||
        prior.created_thread_id !== originThreadId)
    ) {
      const error = new Error('该请求已保存其他内容，请先核对原请求')
      error.code = 'TODO_REQUEST_CONFLICT'
      throw error
    }
    if (!prior && !receipt) {
      store.db
        .prepare(
          'INSERT INTO work_item_todo_drafts (request_id, work_item_id, title, description, created_at, created_by, created_thread_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          draft.requestId,
          item.id,
          draft.title,
          draft.description,
          now(),
          actorType,
          originThreadId
        )
    }
    return listTodoDrafts(store, item.id)
  })
}

export function deleteTodoDraft(store, id, requestId, { acknowledge = false } = {}) {
  return store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    const receipt = store.db
      .prepare('SELECT work_item_id FROM work_item_todo_creations WHERE request_id = ?')
      .get(requestId)
    const canceled = store.db
      .prepare('SELECT work_item_id FROM work_item_todo_cancellations WHERE request_id = ?')
      .get(requestId)
    if (
      (receipt && receipt.work_item_id !== item.id) ||
      (canceled && canceled.work_item_id !== item.id)
    ) {
      throw new Error('新增请求属于其他工作项')
    }
    const draft = store.db
      .prepare('SELECT work_item_id FROM work_item_todo_drafts WHERE request_id = ?')
      .get(requestId)
    if (draft && draft.work_item_id !== item.id) {
      throw new Error('新增请求属于其他工作项')
    }
    if (acknowledge && !receipt) {
      throw new Error('新增结果尚未确认，请先核对或放弃请求')
    }
    if (!receipt && !canceled) {
      store.db
        .prepare(
          'INSERT INTO work_item_todo_cancellations (request_id, work_item_id, created_at) VALUES (?, ?, ?)'
        )
        .run(requestId, item.id, now())
    }
    // 已创建时，放弃请求的响应也可能丢失；只有收到回执后显式确认才清理恢复记录。
    if (!receipt || acknowledge) {
      store.db
        .prepare('DELETE FROM work_item_todo_drafts WHERE work_item_id = ? AND request_id = ?')
        .run(item.id, requestId)
    }
    const status = receipt
      ? store.db
          .prepare('SELECT 1 FROM work_item_todos WHERE id = ? AND work_item_id = ?')
          .get(requestId, item.id)
        ? 'created'
        : 'deleted'
      : 'canceled'
    return { drafts: listTodoDrafts(store, item.id), status }
  })
}
