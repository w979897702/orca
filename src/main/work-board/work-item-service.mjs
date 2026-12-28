import { deliveryScopes, defaultDeliveryScope } from '../../shared/work-items/delivery-scope.ts'
// 工作流适配自 chuspeeism/dashi-taskboard，许可证 Apache-2.0。
import {
  WORK_ITEM_ASSIGNEES,
  WORK_ITEM_PRIORITIES,
  WORK_ITEM_STATUSES
} from './work-item-store.mjs'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets
} from '../../shared/work-items/workflow-preset.ts'

import path from 'node:path'
import { isUiEvidencePath, maxUiEvidenceImages } from '../../shared/work-items/workflow-delivery.ts'
import { rowPreset, stageContext } from './work-item-row.mjs'
import { autoPilotStages } from '../../shared/work-items/workflow-stages.ts'

const MAX_TITLE = 500
const MAX_GROUP_NAME = 80
const MAX_DESCRIPTION = 40_000

function normalizeText(value, label, maximum) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized || normalized.length > maximum) {
    throw new Error(`${label}必须为 1 到 ${maximum} 个字符`)
  }
  return normalized
}

function normalizeOptionalText(value, label, maximum) {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value !== 'string') {
    throw new Error(`${label}必须是文本`)
  }
  const normalized = value.trim()
  if (!normalized) {
    return null
  }
  if (normalized.length > maximum) {
    throw new Error(`${label}不能超过 ${maximum} 个字符`)
  }
  return normalized
}

function normalizeDescription(value) {
  if (value === undefined || value === null) {
    return ''
  }
  if (typeof value !== 'string' || value.length > MAX_DESCRIPTION) {
    throw new Error(`描述不能超过 ${MAX_DESCRIPTION} 个字符`)
  }
  return value.trim()
}

function normalizeId(value, label) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized || normalized.length > 256 || !/^[A-Za-z0-9_.:-]+$/.test(normalized)) {
    throw new Error(`${label}无效`)
  }
  return normalized
}

function normalizeOptionalId(value, label) {
  if (value === undefined || value === null || value === '') {
    return null
  }
  return normalizeId(value, label)
}

function normalizeEnum(value, values, label) {
  if (!values.includes(value)) {
    throw new Error(`${label}无效`)
  }
  return value
}

function normalizeThreadIds(value) {
  if (!Array.isArray(value)) {
    throw new Error('关联会话必须是 ID 数组')
  }
  return [...new Set(value.map((threadId) => normalizeId(threadId, '会话 ID')))]
}

function normalizeIds(value, label) {
  if (!Array.isArray(value) || value.length > 100) {
    throw new Error(`${label}必须是至多 100 个 ID`)
  }
  return [...new Set(value.map((id) => normalizeId(id, label)))]
}

function normalizeTodoConfirmations(value) {
  if (!Array.isArray(value)) {
    throw new Error('已确认待办必须是数组')
  }
  return [...new Set(value.map((id) => normalizeId(id, '已确认待办')))]
}

function normalizeTodoRequestId(value) {
  const id = normalizeId(value, '新增请求 ID')
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) {
    throw new Error('新增请求 ID 必须是 UUID v4')
  }
  return id
}

function normalizeVersion(value) {
  const version = Number(value)
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('Work Item 版本无效，请重新读取后重试')
  }
  return version
}

function assertTodoInput(input) {
  if (
    Object.hasOwn(input || {}, 'continueRequest') ||
    Object.hasOwn(input || {}, 'sourceThreadId')
  ) {
    throw new Error('AI 待办接续已移除，请在界面核对旧请求后手动处理')
  }
}

export class WorkItemService {
  constructor({ store, syncItem }) {
    this.store = store
    this.syncItem = syncItem
  }

  getSnapshot(options) {
    return this.store.getSnapshot(options)
  }

  getItem(id) {
    return { item: this.store.getItem(normalizeId(id, 'Work Item ID')) }
  }

  setAutoPilot(id, { untilStage }) {
    return this.syncItem(
      this.store.updateWorkflowMeta(id, (meta, item, _updatedAt, stages) => {
        const preset = rowPreset(item, meta)
        // 兼容旧版客户端保存的两个埋点截止值。
        const legacy =
          preset === 'standard' &&
          (untilStage === 'tracking_review' || untilStage === 'tracking_verify')
        if (
          untilStage !== null &&
          !legacy &&
          !autoPilotStages(stageContext(this.store.db, item, stages, preset)).includes(untilStage)
        ) {
          throw new Error('自动驾驶的截止阶段不属于当前预设')
        }
        meta.autoPilotUntil = untilStage
      })
    )
  }

  setDelivery(id, patch) {
    if (
      patch.uiEvidence &&
      (patch.uiEvidence.length > maxUiEvidenceImages ||
        patch.uiEvidence.some(
          ({ path: file }) => !path.isAbsolute(file) || !isUiEvidencePath(file)
        ))
    ) {
      throw new Error('交付单最多登记 12 张图片，每张都需要本机绝对路径')
    }
    return this.store.updateWorkflowMeta(id, (meta, _item, updatedAt) => {
      meta.delivery = { ...meta.delivery, ...patch, updatedAt }
    })
  }

  setStage(id, input, validateRun) {
    const item = this.store.setStage(normalizeId(id, 'Work Item ID'), input, validateRun)
    // 已绑定的主控可直接执行阶段，运行前同步现有工作区的角色路由。
    return input.status === 'in_progress' ? this.syncItem(item, input.stage) : item
  }

  createItem(input, context = {}) {
    const threadId = normalizeOptionalId(context.threadId, '会话 ID')
    const {
      workflowPreset = 'standard',
      deliveryScope = defaultDeliveryScope,
      crossReviewMode = defaultCrossReviewMode(workflowPreset)
    } = input ?? {}
    return this.store.createItem(
      {
        title: normalizeText(input?.title, 'Work Item 标题', MAX_TITLE),
        description: normalizeDescription(input?.description),
        deliveryScope: normalizeEnum(deliveryScope, deliveryScopes, '交付范围'),
        workflowPreset: normalizeEnum(workflowPreset, workflowPresets, '场景预设'),
        crossReviewMode: normalizeEnum(crossReviewMode, crossReviewModes, '交叉复核'),
        status: normalizeEnum(input?.status ?? 'todo', WORK_ITEM_STATUSES, 'Work Item 状态'),
        priority: normalizeEnum(
          input?.priority ?? 'none',
          WORK_ITEM_PRIORITIES,
          'Work Item 优先级'
        ),
        assignee: normalizeEnum(
          input?.assignee ?? (context.actorType === 'agent' ? 'agent' : 'user'),
          WORK_ITEM_ASSIGNEES,
          'Work Item 负责人'
        ),
        groupName: normalizeOptionalText(input?.groupName, '分组名称', MAX_GROUP_NAME),
        workspaceId: normalizeOptionalId(input?.workspaceId, 'Workspace ID'),
        threadIds:
          input?.threadIds === undefined
            ? threadId
              ? [threadId]
              : []
            : normalizeThreadIds(input.threadIds)
      },
      { actorType: context.actorType, creationId: context.creationId }
    )
  }

  updateItem(id, input, context = {}) {
    return this.syncItem(this.updateItemRecord(id, input, context))
  }

  updateItemRecord(id, input, context = {}) {
    const changes = {}
    if (Object.hasOwn(input || {}, 'deliveryScope')) {
      changes.deliveryScope = normalizeEnum(input.deliveryScope, deliveryScopes, '交付范围')
    }
    if (Object.hasOwn(input || {}, 'workflowPreset')) {
      changes.workflowPreset = normalizeEnum(input.workflowPreset, workflowPresets, '场景预设')
    }
    if (Object.hasOwn(input || {}, 'crossReviewMode')) {
      changes.crossReviewMode = normalizeEnum(input.crossReviewMode, crossReviewModes, '交叉复核')
    }
    if (Object.hasOwn(input || {}, 'title')) {
      changes.title = normalizeText(input.title, 'Work Item 标题', MAX_TITLE)
    }
    if (Object.hasOwn(input || {}, 'description')) {
      changes.description = normalizeDescription(input.description)
    }
    if (Object.hasOwn(input || {}, 'status')) {
      changes.status = normalizeEnum(input.status, WORK_ITEM_STATUSES, 'Work Item 状态')
    }
    if (Object.hasOwn(input || {}, 'priority')) {
      changes.priority = normalizeEnum(input.priority, WORK_ITEM_PRIORITIES, 'Work Item 优先级')
    }
    if (Object.hasOwn(input || {}, 'assignee')) {
      changes.assignee = normalizeEnum(input.assignee, WORK_ITEM_ASSIGNEES, 'Work Item 负责人')
    }
    if (Object.hasOwn(input || {}, 'groupName')) {
      changes.groupName = normalizeOptionalText(input.groupName, '分组名称', MAX_GROUP_NAME)
    }
    if (Object.hasOwn(input || {}, 'workspaceId')) {
      changes.workspaceId = normalizeOptionalId(input.workspaceId, 'Workspace ID')
    }
    if (Object.hasOwn(input || {}, 'threadIds')) {
      changes.threadIds = normalizeThreadIds(input.threadIds)
    }
    if (Object.hasOwn(input || {}, 'blockedByIds')) {
      changes.blockedByIds = normalizeIds(input.blockedByIds, '依赖 Work Item ID')
    }
    if (!Object.keys(changes).length) {
      throw new Error('没有可更新的 Work Item 字段')
    }
    return this.store.updateItem(normalizeId(id, 'Work Item ID'), changes, {
      ifVersion: input?.baseline ? undefined : normalizeVersion(input?.ifVersion),
      baseline: input?.baseline,
      confirmedTodoIds:
        input?.confirmedTodoIds === undefined
          ? undefined
          : normalizeTodoConfirmations(input.confirmedTodoIds),
      threadId: normalizeOptionalId(context.threadId, '会话 ID'),
      actorType: context.actorType
    })
  }

  moveItem(id, input, context = {}) {
    const targetStatus = normalizeEnum(input?.targetStatus, WORK_ITEM_STATUSES, '目标状态')
    return this.store.moveItem(normalizeId(id, 'Work Item ID'), {
      targetStatus,
      targetGroupName: Object.hasOwn(input || {}, 'targetGroupName')
        ? normalizeOptionalText(input.targetGroupName, '目标分组名称', MAX_GROUP_NAME)
        : undefined,
      beforeItemId: normalizeOptionalId(input?.beforeItemId, '目标 Work Item ID'),
      ifVersion: input?.baseline ? undefined : normalizeVersion(input?.ifVersion),
      baseline: input?.baseline,
      confirmedTodoIds:
        input?.confirmedTodoIds === undefined
          ? undefined
          : normalizeTodoConfirmations(input.confirmedTodoIds),
      threadId: normalizeOptionalId(context.threadId, '会话 ID'),
      assignee: context.actorType === 'agent' && targetStatus === 'in_progress' ? 'agent' : null,
      actorType: context.actorType
    })
  }

  moveGroup(input) {
    if (!Object.hasOwn(input || {}, 'groupName')) {
      throw new Error('缺少分组名称')
    }
    return this.store.moveGroup({
      status: normalizeEnum(input.status, WORK_ITEM_STATUSES, '目标状态'),
      groupName: normalizeOptionalText(input.groupName, '分组名称', MAX_GROUP_NAME),
      beforeGroupName:
        input.beforeGroupName !== undefined
          ? normalizeOptionalText(input.beforeGroupName, '目标分组名称', MAX_GROUP_NAME)
          : undefined,
      projectedGroupNames: input.projectedGroupNames?.map((name) =>
        normalizeOptionalText(name, '分组名称', MAX_GROUP_NAME)
      ),
      ifVersion: normalizeVersion(input.ifVersion)
    })
  }

  listTodos(id) {
    const itemId = normalizeId(id, 'Work Item ID')
    return {
      todos: this.store.listTodos(itemId),
      pendingCreations: this.store.listPendingTodoCreations(itemId)
    }
  }

  changeTodo(id, input, context = {}) {
    assertTodoInput(input)
    const action = normalizeEnum(
      input?.action,
      ['create', 'update', 'delete', 'complete', 'reopen'],
      '待办操作'
    )
    const data = {}
    if (action === 'create') {
      data.requestId = normalizeTodoRequestId(input.requestId)
      data.title = normalizeText(input.title, '待办标题', MAX_TITLE)
      data.description = normalizeDescription(input.description)
    }
    if (action === 'update') {
      if (Object.hasOwn(input, 'title')) {
        data.title = normalizeText(input.title, '待办标题', MAX_TITLE)
      }
      if (Object.hasOwn(input, 'description')) {
        data.description = normalizeDescription(input.description)
      }
      if (data.title === undefined && data.description === undefined) {
        throw new Error('没有可修改的待办字段')
      }
    }
    if (action !== 'create') {
      data.todoId = normalizeId(input.todoId, '待办 ID')
      data.ifRevision = normalizeVersion(input.ifRevision)
    }
    const actorType = context.actorType === 'agent' ? 'agent' : 'user'
    const result = this.store.changeTodo(normalizeId(id, 'Work Item ID'), action, data, {
      actorType,
      threadId: normalizeOptionalId(context.threadId, '会话 ID')
    })
    return result
  }

  listTodoDrafts(id) {
    return { drafts: this.store.listTodoDrafts(normalizeId(id, 'Work Item ID')) }
  }

  changeTodoDraft(id, input, context = {}) {
    assertTodoInput(input)
    const actorType = context.actorType === 'agent' ? 'agent' : 'user'
    const threadId = normalizeOptionalId(context.threadId, '会话 ID')
    const itemId = normalizeId(id, 'Work Item ID')
    const requestId = normalizeTodoRequestId(input?.requestId)
    const action = normalizeEnum(input?.action, ['save', 'remove', 'acknowledge'], '恢复记录操作')
    if (action === 'remove' || action === 'acknowledge') {
      return this.store.deleteTodoDraft(itemId, requestId, {
        acknowledge: action === 'acknowledge'
      })
    }
    const drafts = this.store.saveTodoDraft(
      itemId,
      {
        requestId,
        title: normalizeText(input.title, '待办标题', MAX_TITLE),
        description: normalizeDescription(input.description)
      },
      { actorType, threadId }
    )
    return { drafts }
  }

  readContext(id, options = {}) {
    return this.store.readContext(normalizeId(id, 'Work Item ID'), options)
  }

  deleteItem(id, input = {}) {
    return this.store.deleteItem(normalizeId(id, 'Work Item ID'), {
      ifVersion: normalizeVersion(input?.ifVersion)
    })
  }

  undoDeleteItem(id) {
    return this.store.undoDeleteItem(normalizeId(id, 'Work Item ID'))
  }
}
