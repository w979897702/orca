import type { DocWatchEntry } from './doc-watch'
import { currentWorkStage, type WorkflowStages } from './workflow-stages'
import type { WorkflowPreset } from './workflow-preset'

function versionRange(e: DocWatchEntry) {
  const { baseline, latest } = e
  if (!baseline || !latest) {
    throw new Error('缺少核对影响所需的版本')
  }
  if (e.kind === 'figma') {
    return `version: ${baseline.version} → ${latest.version}`
  }
  const label = (v: typeof latest) =>
    v.versionKind === 'latest_modify_time'
      ? `修改时间 ${new Date(Number(v.version) * 1000).toISOString()}（${v.version}）`
      : `revision_id: ${v.version}`
  return baseline.versionKind !== 'latest_modify_time' &&
    latest.versionKind !== 'latest_modify_time'
    ? `revision_id: ${baseline.version} → ${latest.version}`
    : `${label(baseline)} → ${label(latest)}`
}

export function buildDocWatchReviewInstruction(
  item: {
    identifier: string
    title: string
    workflowPreset: WorkflowPreset
    workflowStages: WorkflowStages
  },
  repositories: string[],
  updates: DocWatchEntry[]
) {
  return [
    `核对 ${item.identifier}「${item.title}」的 PRD / Figma 变更影响。`,
    `当前阶段：${currentWorkStage(item) ?? '暂无运行中阶段'}。关联仓库：${repositories.join('、') || '未关联'}。`,
    ...updates.map(
      (e) =>
        `${e.name} ${e.url} · ${e.reasons.join(', ')} · ${versionRange(e)}${e.nodeId ? ` · node-id=${e.nodeId}` : ''}${e.reasons.includes('comments_changed') ? ' · 未解决评论变动，请核对当前讨论及回复。' : ''}`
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
