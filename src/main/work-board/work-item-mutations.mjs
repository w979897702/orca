import {
  hasLegacyMainTrackWithoutFeatureTest,
  hasWorkFactAudit,
  stageRunBlocker,
  autoPilotStages,
  workflowStageIds,
  workflowStageStatuses
} from '../../shared/work-items/workflow-stages.ts'
import { normalizeVersionKey } from '../../shared/work-items/release-calendar.ts'
import { rowPreset, storedPreset, stageContext } from './work-item-row.mjs'
import { randomUUID } from 'node:crypto'
const WORK_ITEM_UNDO_WINDOW_MS = 10000
const now = () => new Date().toISOString()

function checkReleaseGroup(store, id, preset, group, status) {
  if (preset !== 'release' || status === 'canceled') {
    return
  }
  const key = normalizeVersionKey(group ?? '')
  if (!key) {
    throw new Error('版本总控需要指定版本号，例如 2.2.0')
  }
  const existing = store.db
    .prepare(`SELECT identifier, group_name FROM work_items
    WHERE deleted_at IS NULL AND status <> 'canceled' AND id <> ?
    AND json_extract(workflow_stages_json, '$."$meta".workflowPreset') = 'release'`)
    .all(id)
    .find((row) => normalizeVersionKey(row.group_name ?? '') === key)
  if (existing) {
    throw new Error(`该版本已有版本总控，请使用 ${existing.identifier}`)
  }
}

export function createItem(store, input, { actorType, creationId } = {}) {
  if (input.workspaceId != null) {
    throw new Error('请先创建工作项，再通过“交给 Codex”准备专属 Workspace')
  }
  if (actorType === 'agent' && input.status === 'pending') {
    throw new Error('搁置只能由用户手动设置和恢复')
  }
  const timestamp = now()
  // 手机建单与排期导入的内部重试标识，外部请求不能指定 Work ID。
  if (creationId !== undefined && !/^(?:mobile|schedule)-record-[0-9a-f-]{36}$/i.test(creationId)) {
    throw new Error('创建请求标识无效')
  }
  const id = creationId || randomUUID()
  if (creationId && store.itemRow(id)) {
    return store.getItem(id)
  }
  store.transaction(() => {
    checkReleaseGroup(store, id, input.workflowPreset, input.groupName, input.status)
    const sortOrder = Number(
      store.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM work_items WHERE status = ? AND deleted_at IS NULL'
        )
        .get(input.status).value
    )
    store.db
      .prepare(`
        INSERT INTO work_items (
          id, identifier, legacy_todo_id, title, description, status, priority, assignee,
          workflow_preset, cross_review_mode, workflow_stages_json, group_name, workspace_id, sort_order, version, completed_at, deleted_at, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)
      `)
      .run(
        id,
        store.nextIdentifier(),
        input.title,
        input.description,
        input.status,
        input.priority,
        input.assignee,
        storedPreset(input.workflowPreset),
        input.crossReviewMode,
        JSON.stringify({
          $meta: {
            deliveryScope: input.deliveryScope,
            workflowPreset: input.workflowPreset === 'release' ? 'release' : undefined
          }
        }),
        input.groupName,
        input.workspaceId,
        sortOrder,
        input.status === 'done' ? timestamp : null,
        timestamp,
        timestamp
      )
    store.contexts.initialize(store.itemRow(id))
    store.replaceThreadIds(id, input.threadIds)
    store.ensureGroup(input.status, input.groupName)
  })
  return store.getItem(id)
}

export function updateItem(
  store,
  id,
  changes,
  { ifVersion, baseline, threadId = null, actorType, confirmedTodoIds } = {}
) {
  let appliedBaseline
  store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    if (baseline) {
      store.baselines.check(item, store.contexts, baseline, [
        ...new Set([
          ...Object.keys(changes),
          'workspaceId',
          'status',
          ...(changes.status ? ['title', 'description', 'blockedByIds'] : [])
        ])
      ])
    } else {
      store.assertVersion(item, ifVersion)
    }
    store.assertAgentWrite(item, { actorType, threadId }, changes.status)
    store.assertTodoCompletion(item, changes.status, confirmedTodoIds)
    if (changes.blockedByIds !== undefined) {
      store.replaceDependencies(item.id, changes.blockedByIds)
    }
    if (Object.hasOwn(changes, 'workspaceId') && changes.workspaceId !== item.workspace_id) {
      throw new Error('不能直接更换或清空 Workspace，请通过“交给 Codex”准备专属环境')
    }
    const bodyChanged =
      (changes.description !== undefined && changes.description !== item.description) ||
      (changes.title !== undefined && changes.title !== item.title)
    if (bodyChanged) {
      store.contexts.record(item, undefined, { actorType, threadId })
    }
    const preset = rowPreset(item)
    const nextPreset = changes.workflowPreset ?? preset
    const nextGroup = Object.hasOwn(changes, 'groupName') ? changes.groupName : item.group_name
    checkReleaseGroup(store, item.id, nextPreset, nextGroup, changes.status ?? item.status)
    if (changes.deliveryScope || nextPreset !== preset) {
      const stages = JSON.parse(item.workflow_stages_json)
      // 两种核对共用阶段 ID，切换预设时各自保留进度。
      if ((nextPreset === 'release') !== (preset === 'release')) {
        stages.$meta ??= {}
        const other = stages.$meta.otherFactAudit
        stages.$meta.otherFactAudit = stages.fact_audit
        stages.fact_audit = other
      }
      if (nextPreset !== preset) {
        stages.$meta ??= {}
        stages.$meta.workflowPreset = nextPreset === 'release' ? 'release' : undefined
      }
      if (changes.deliveryScope) {
        stages.$meta = { ...stages.$meta, deliveryScope: changes.deliveryScope }
      }
      if (
        stages.$meta?.autoPilotUntil &&
        !autoPilotStages(stageContext(store.db, item, stages, nextPreset)).includes(
          stages.$meta.autoPilotUntil
        )
      ) {
        stages.$meta.autoPilotUntil = null
      }
      store.db
        .prepare('UPDATE work_items SET workflow_stages_json = ? WHERE id = ?')
        .run(JSON.stringify(stages), item.id)
    }
    const nextStatus = changes.status ?? item.status
    const timestamp = now()
    store.db
      .prepare(`
        UPDATE work_items SET title = ?, description = ?, status = ?, priority = ?, assignee = ?, group_name = ?, workspace_id = ?,
          workflow_preset = ?, cross_review_mode = ?, completed_at = ?, version = version + 1, updated_at = ? WHERE id = ?
      `)
      .run(
        changes.title ?? item.title,
        Object.hasOwn(changes, 'description') ? changes.description : item.description,
        nextStatus,
        changes.priority ?? item.priority,
        changes.assignee ?? item.assignee,
        nextGroup,
        Object.hasOwn(changes, 'workspaceId') ? changes.workspaceId : item.workspace_id,
        storedPreset(nextPreset),
        changes.crossReviewMode ?? item.cross_review_mode,
        nextStatus === 'done' ? item.completed_at || timestamp : null,
        timestamp,
        item.id
      )
    if (nextStatus !== item.status) {
      store.writeItemOrder(item.status, store.orderedItemIds(item.status, item.id), timestamp)
      store.writeItemOrder(
        nextStatus,
        [...store.orderedItemIds(nextStatus, item.id), item.id],
        timestamp,
        item.id
      )
    }
    if (changes.threadIds !== undefined) {
      store.replaceThreadIds(item.id, changes.threadIds)
    }
    store.attachThread(item.id, threadId)
    if (bodyChanged) {
      store.contexts.record(store.itemRow(item.id), undefined, { actorType, threadId })
    }
    store.ensureGroup(
      nextStatus,
      Object.hasOwn(changes, 'groupName') ? changes.groupName : item.group_name
    )
    if (baseline) {
      appliedBaseline = store.baselines.afterWrite(
        store.itemRow(id),
        store.contexts,
        baseline,
        Object.keys(changes)
      )
    }
  })
  const result = store.getItem(id)
  return baseline ? { ...result, baseline: appliedBaseline } : result
}

export function moveItem(
  store,
  id,
  {
    targetStatus,
    targetGroupName,
    beforeItemId = null,
    ifVersion,
    baseline,
    threadId = null,
    assignee = null,
    actorType,
    confirmedTodoIds
  }
) {
  let appliedBaseline
  store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    if (baseline && beforeItemId === null) {
      store.baselines.check(item, store.contexts, baseline, [
        'status',
        'groupName',
        'description',
        'title',
        'workspaceId'
      ])
    } else {
      store.assertVersion(item, ifVersion)
    }
    store.assertAgentWrite(item, { actorType, threadId }, targetStatus)
    store.assertTodoCompletion(item, targetStatus, confirmedTodoIds)
    const groupName = targetGroupName === undefined ? item.group_name : targetGroupName
    checkReleaseGroup(store, item.id, rowPreset(item), groupName, targetStatus)
    const targetIds = store.orderedItemIds(targetStatus, item.id)
    let index = targetIds.length
    if (beforeItemId !== null) {
      const before = store.itemRow(beforeItemId)
      if (
        !before ||
        before.status !== targetStatus ||
        (targetGroupName !== undefined && before.group_name !== groupName)
      ) {
        throw new Error('Work Item 排序目标无效')
      }
      index = targetIds.indexOf(before.id)
      if (index < 0) {
        throw new Error('Work Item 排序目标不存在')
      }
    } else if (targetGroupName !== undefined) {
      const peers = store.db
        .prepare(
          'SELECT id FROM work_items WHERE status = ? AND group_name IS ? AND deleted_at IS NULL AND id <> ? ORDER BY sort_order, created_at, id'
        )
        .all(targetStatus, groupName, item.id)
      if (peers.length) {
        index = targetIds.indexOf(peers.at(-1).id) + 1
      }
    }
    targetIds.splice(index, 0, item.id)
    const timestamp = now()
    store.db
      .prepare(
        'UPDATE work_items SET group_name = ?, assignee = ?, completed_at = ?, version = version + 1, updated_at = ? WHERE id = ?'
      )
      .run(
        groupName,
        assignee || item.assignee,
        targetStatus === 'done' ? item.completed_at || timestamp : null,
        timestamp,
        item.id
      )
    if (item.status !== targetStatus) {
      store.writeItemOrder(item.status, store.orderedItemIds(item.status, item.id), timestamp)
    }
    store.writeItemOrder(targetStatus, targetIds, timestamp, item.id)
    store.attachThread(item.id, threadId)
    store.ensureGroup(targetStatus, groupName)
    if (baseline) {
      appliedBaseline = store.baselines.afterWrite(store.itemRow(id), store.contexts, baseline, [
        'status',
        'groupName',
        'assignee'
      ])
    }
  })
  const result = store.getItem(id)
  return baseline ? { ...result, baseline: appliedBaseline } : result
}

export function deleteItem(store, id, { ifVersion }) {
  const item = store.itemRow(id)
  if (!item) {
    throw new Error('Work Item 不存在')
  }
  store.assertVersion(item, ifVersion)
  const deletedAt = now()
  store.transaction(() => {
    store.contexts.record(item)
    store.db
      .prepare(
        'UPDATE work_items SET deleted_at = ?, version = version + 1, updated_at = ? WHERE id = ?'
      )
      .run(deletedAt, deletedAt, item.id)
    store.writeItemOrder(item.status, store.orderedItemIds(item.status, item.id), deletedAt)
  })
  store.onDeletionChanged?.()
  return {
    snapshot: store.getSnapshot(),
    deletedItemId: item.id,
    undoUntil: new Date(new Date(deletedAt).getTime() + WORK_ITEM_UNDO_WINDOW_MS).toISOString()
  }
}

export function undoDeleteItem(store, id) {
  const item = store.itemRow(id, { includeDeleted: true })
  if (!item?.deleted_at) {
    throw new Error('Work Item 不存在或无需撤销')
  }
  if (Date.now() - new Date(item.deleted_at).getTime() > WORK_ITEM_UNDO_WINDOW_MS) {
    throw new Error('撤销时间已结束')
  }
  store.transaction(() => {
    const timestamp = now()
    if (
      item.workspace_id &&
      store.db
        .prepare(
          "SELECT 1 FROM work_item_workspace_owners o JOIN workspaces w ON w.id=o.workspace_id WHERE w.branch_name='' AND o.workspace_id=? AND o.work_item_id!=?"
        )
        .get(item.workspace_id, item.id)
    ) {
      throw new Error('原目录已绑定其他 Work，无法撤销删除')
    }
    const ids = store.orderedItemIds(item.status, item.id)
    checkReleaseGroup(store, item.id, rowPreset(item), item.group_name, item.status)
    const index = Math.min(Math.max(Number(item.sort_order), 0), ids.length)
    ids.splice(index, 0, item.id)
    store.db
      .prepare(
        'UPDATE work_items SET deleted_at = NULL, version = version + 1, updated_at = ? WHERE id = ?'
      )
      .run(timestamp, item.id)
    store.writeItemOrder(item.status, ids, timestamp)
    store.ensureGroup(item.status, item.group_name)
  })
  store.onDeletionChanged?.()
  return store.getSnapshot()
}

export function setStage(
  store,
  id,
  { stage, status, incrementRunCount, ifStageUpdatedAt },
  validateRun
) {
  return store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    if (['done', 'canceled'].includes(item.status)) {
      throw new Error('已结束的工作项只能查看阶段进度')
    }
    const stages = JSON.parse(item.workflow_stages_json)
    const preset = rowPreset(item, stages.$meta)
    if (!workflowStageIds[preset].includes(stage) || !workflowStageStatuses.includes(status)) {
      throw new Error('当前工作项的阶段或阶段状态无效')
    }
    const previous = stages[stage]
    if (ifStageUpdatedAt !== undefined && ifStageUpdatedAt !== (previous?.updatedAt ?? null)) {
      throw new Error('阶段状态已变化，请刷新后重试')
    }
    validateRun?.(preset)
    // 发送失败时允许原样回滚进行中状态，重新计次则必须再次验证。
    if (status === 'in_progress' && (incrementRunCount || previous?.status !== 'in_progress')) {
      const blocker = stageRunBlocker(stageContext(store.db, item, stages, preset), stage)
      if (blocker) {
        throw new Error(
          {
            hidden: '当前工作项不适用需求 FACT 核对',
            both: '需先完成功能开发、埋点开发（或跳过埋点）',
            implement: '需先完成功能开发',
            tracking_implement: '需先完成埋点开发（或跳过埋点）'
          }[blocker]
        )
      }
    }
    // 同一毫秒的连续操作也各有版本，发送失败只撤回自己的状态变更。
    const updatedAt = new Date(
      Math.max(Date.now(), (previous?.updatedAt ? Date.parse(previous.updatedAt) : 0) + 1)
    ).toISOString()
    // 首次记录验收时保留开发的待办，避免日报把新流程识别为旧七阶段。
    if (stage === 'tracking_verify' && !['done', 'skipped'].includes(previous?.status)) {
      stages.tracking_implement ??= { status: 'idle' }
    }
    // 用写入前的进度识别旧单，避免新单跳到验收或交付后漏掉功能测试。
    if (
      preset === 'standard' &&
      (stage === 'ui_acceptance' || stage === 'review_deliver') &&
      !stages.feature_test &&
      !hasLegacyMainTrackWithoutFeatureTest(stages)
    ) {
      stages.feature_test = { status: 'idle' }
    }
    if (
      stage === 'review_deliver' &&
      !stages.fact_audit &&
      hasWorkFactAudit(stageContext(store.db, item, stages, preset))
    ) {
      stages.fact_audit = { status: 'idle' }
    }
    stages[stage] = {
      status,
      updatedAt,
      runCount: (previous?.runCount ?? 0) + (incrementRunCount ? 1 : 0)
    }
    store.db
      .prepare(
        'UPDATE work_items SET workflow_stages_json = ?, version = version + 1, updated_at = ? WHERE id = ?'
      )
      .run(JSON.stringify(stages), updatedAt, item.id)
    return store.getItem(item.id)
  })
}

export function updateWorkflowMeta(store, id, update) {
  return store.transaction(() => {
    const item = store.itemRow(id)
    if (!item) {
      throw new Error('Work Item 不存在')
    }
    const stages = JSON.parse(item.workflow_stages_json)
    const updatedAt = now()
    stages.$meta ??= {}
    update(stages.$meta, item, updatedAt, stages)
    store.db
      .prepare(
        'UPDATE work_items SET workflow_stages_json = ?, version = version + 1, updated_at = ? WHERE id = ?'
      )
      .run(JSON.stringify(stages), updatedAt, item.id)
    return store.getItem(item.id)
  })
}
