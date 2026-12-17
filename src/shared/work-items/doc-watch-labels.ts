import type { DocWatchEntry, DocWatchChangeReason } from './doc-watch'
type Translate = (key: string, fallback: string) => string

export function docSources(updates: DocWatchEntry[]) {
  const kinds = new Set(updates.map((entry) => entry.kind))
  return [kinds.has('feishu') && 'PRD', kinds.has('figma') && 'Figma'].filter(Boolean).join('·')
}

export function docUpdateLabel(updates: DocWatchEntry[], t: Translate) {
  const first = updates[0]?.kind
  if (!first) {
    return ''
  }
  if (updates.some((entry) => entry.kind !== first)) {
    return t('workBoard.docWatch.both', 'PRD and Figma updated')
  }
  return first === 'feishu'
    ? t('workBoard.docWatch.prd', 'PRD updated')
    : t('workBoard.docWatch.figma', 'Figma updated')
}

export function docReasons(updates: DocWatchEntry[], t: Translate) {
  const labels = new Map<DocWatchEntry['kind'], Set<string>>()
  for (const entry of updates) {
    const group = labels.get(entry.kind) ?? new Set<string>()
    labels.set(entry.kind, group)
    const source = entry.kind === 'feishu' ? 'PRD' : 'Figma'
    for (const reason of entry.reasons) {
      const byTime = reason === 'doc_revised' && entry.latest?.versionKind === 'latest_modify_time'
      const label = byTime
        ? t('workBoard.docWatch.modified', 'Document modification time changed')
        : docReasonLabel(reason, t)
      group.add(`${source} ${label}`)
    }
  }
  // 折叠态先为每个来源保留一条原因。
  const groups = [...labels.values()].map((group) => [...group])
  return [...groups.map(([first]) => first), ...groups.flatMap((group) => group.slice(1))].filter(
    Boolean
  )
}

function docReasonLabel(reason: DocWatchChangeReason, t: Translate) {
  switch (reason) {
    case 'doc_revised':
      return t('workBoard.docWatch.revised', 'Document revised')
    case 'comments_changed':
      return t('workBoard.docWatch.comments', 'Unresolved comments changed')
    case 'figma_node_changed':
      return t('workBoard.docWatch.node', 'Design node changed')
    case 'figma_file_changed':
      return t('workBoard.docWatch.file', 'Design file changed')
  }
}

export function docWatchStatus(entry: DocWatchEntry, t: Translate) {
  if (entry.muted) {
    return t('workBoard.sentinel.muted', 'Muted')
  }
  if (entry.unsupported) {
    return t('workBoard.sentinel.unsupported', 'Unsupported')
  }
  if (entry.hasUpdate) {
    return t('workBoard.sentinel.docUpdated', 'Updated')
  }
  if (!entry.latest || entry.error) {
    return t('workBoard.sentinel.unchecked', 'Pending check')
  }
  return t('workBoard.sentinel.synced', 'Synced')
}
