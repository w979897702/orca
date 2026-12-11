import type { DocWatchChangeReason, DocWatchKind } from './doc-watch'
type Translate = (key: string, fallback: string) => string

export function docKindLabel(kind: DocWatchKind, t: Translate) {
  return kind === 'feishu'
    ? t('workBoard.docWatch.prd', 'PRD updated')
    : t('workBoard.docWatch.figma', 'Figma updated')
}
export function docReasonLabel(reason: DocWatchChangeReason, t: Translate) {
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
