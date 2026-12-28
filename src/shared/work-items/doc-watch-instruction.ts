import type { DocWatchChangeReason, DocWatchEntry } from './doc-watch'
import { currentWorkStage, type WorkflowStages } from './workflow-stages'
import type { DeliveryScope } from './delivery-scope'
import type { WorkflowPreset } from './workflow-preset'

const reasonLabels: Record<DocWatchChangeReason, string> = {
  doc_revised: '正文版本更新',
  comments_changed: '未解决评论变动',
  figma_node_changed: '设计节点更新',
  figma_file_changed: '设计文件更新'
}

const timeOptions = {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
} as const
const beijingTime = new Intl.DateTimeFormat('sv-SE', timeOptions)
const beijingTimeWithOffset = new Intl.DateTimeFormat('sv-SE', {
  ...timeOptions,
  timeZoneName: 'shortOffset'
})

export function formatBeijingDateTime(value: string, withOffset = false) {
  const date = /^\d+$/.test(value)
    ? new Date(Number(value) * (value.length === 13 ? 1 : 1000))
    : new Date(value)
  const formatter = withOffset ? beijingTimeWithOffset : beijingTime
  return Number.isNaN(date.getTime()) ? '—' : formatter.format(date)
}

function versionRange(e: DocWatchEntry) {
  const { baseline, latest, editedAt, updatedAt } = e
  if (!baseline || !latest) {
    throw new Error('缺少核对影响所需的版本')
  }
  const time = editedAt || updatedAt
  const timestamp = time
    ? ` · ${editedAt ? '修改' : '更新'}时间 ${formatBeijingDateTime(time)}（北京时间）`
    : ''
  if (e.kind === 'figma') {
    return `version: ${baseline.version} → ${latest.version}${timestamp}`
  }
  const discovery =
    updatedAt && e.reasons.includes('comments_changed')
      ? ` · 评论变动发现于 ${formatBeijingDateTime(updatedAt)}（北京时间）`
      : ''
  const label = (v: typeof latest) =>
    v.versionKind === 'latest_modify_time'
      ? `最后修改 ${formatBeijingDateTime(v.version)}，北京时间`
      : `revision_id: ${v.version}`
  const oldTime = baseline.versionKind === 'latest_modify_time'
  const newTime = latest.versionKind === 'latest_modify_time'
  if (oldTime !== newTime) {
    return `${label(baseline)} → ${label(latest)}${discovery}`
  }
  if (baseline.version === latest.version) {
    return `正文未变（${label(latest)}）${discovery}`
  }
  if (newTime) {
    return `正文修改时间 ${formatBeijingDateTime(baseline.version)} → ${formatBeijingDateTime(latest.version)}（北京时间）${discovery}`
  }
  return `revision_id: ${baseline.version} → ${latest.version}${discovery || timestamp}`
}

export function buildDocWatchReviewInstruction(
  item: {
    identifier: string
    title: string
    workflowPreset: WorkflowPreset
    deliveryScope?: DeliveryScope
    repos?: string[]
    workflowStages: WorkflowStages
  },
  workspaceRepositories: string[] | undefined,
  updates: DocWatchEntry[]
) {
  const repositories = workspaceRepositories ?? item.repos ?? []
  return [
    `核对 ${item.identifier}「${item.title}」的 PRD / Figma 变更影响。`,
    `当前阶段：${currentWorkStage({ ...item, repos: repositories }) ?? '暂无运行中阶段'}。关联仓库：${repositories.join('、') || '未关联'}。`,
    ...updates.map(
      (e) =>
        `${e.name} ${e.url} · ${e.reasons.map((reason) => reasonLabels[reason]).join('、')} · ${versionRange(e)}${e.nodeId ? ` · node-id=${e.nodeId}` : ''}${e.reasons.includes('comments_changed') ? ' · 请核对当前讨论及回复。' : ''}`
    ),
    ...(updates.some(
      (e) =>
        e.baseline?.versionKind === 'latest_modify_time' ||
        e.latest?.versionKind === 'latest_modify_time'
    )
      ? [
          '修改时间仅用于定位变更。使用 lark-cli docs +fetch 和 lark-cli drive file.comments list（--as user）获取最新正文与未解决评论，对照当前方案和代码；有历史快照时再逐项比对。'
        ]
      : []),
    '对可按版本号获取的旧版和新版做精准 Diff。Figma 节点链接仅比较指定节点子树。过滤错别字、格式噪声，逐项评估技术方案、已写代码、埋点 YAML 和 UI 验收，注明涉及文件、证据和建议。无法获取历史版本时说明缺口。向用户汇报后等待决定。'
  ].join('\n')
}
