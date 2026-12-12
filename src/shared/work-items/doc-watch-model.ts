import * as z from 'zod'
export const changeReasons = [
  'doc_revised',
  'comments_changed',
  'figma_node_changed',
  'figma_file_changed'
] as const
export type DocWatchChangeReason = (typeof changeReasons)[number]
export type DocWatchKind = 'feishu' | 'figma'
export const docWatchSnapshot = z.lazy(() => {
  const version = z.object({
    version: z.string(),
    versionKind: z.enum(['revision_id', 'latest_modify_time']).optional(),
    nodeHash: z.string().optional(),
    comments: z.string().optional()
  })
  return z.object({
    entries: z.array(
      z.object({
        workId: z.string(),
        url: z.string(),
        name: z.string(),
        docToken: z.string().optional(),
        kind: z.enum(['feishu', 'figma']),
        nodeId: z.string().optional(),
        fileKey: z.string().optional(),
        muted: z.boolean(),
        unsupported: z.boolean().optional(),
        checkedAt: z.string(),
        lastSuccessAt: z.string().optional(),
        editedAt: z.string().optional(),
        updatedAt: z.string().optional(),
        checkedFileVersion: z.string().optional(),
        baseline: version.optional(),
        latest: version.optional(),
        reasons: z.array(z.enum(changeReasons)),
        hasUpdate: z.boolean(),
        error: z.string().optional()
      })
    )
  })
})
export type DocWatchSnapshot = z.infer<typeof docWatchSnapshot>
export type DocWatchEntry = DocWatchSnapshot['entries'][number]
