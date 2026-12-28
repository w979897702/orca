export type Preview = {
  mode: 'full' | 'cache' | 'overview' | 'usage'
  shells: { workspacePath: string }[]
  rootContents?: boolean
  previewId?: string
  orcaWarning?: string
  entries: {
    workspaceId: string | null
    retained?: boolean
    totalBytes: number | null
    cacheBytes: number
    overdue: boolean
    unpublished: string[]
    artifacts: { path: string; bytes: number }[]
    skippedArtifacts: { path: string; reason: string }[]
    dirtyRepositories?: string[]
    iosCaches?: { bytes: number | null; path: string; reason?: string }[]
    residuals?: { worktreePath: string; bytes: number }[]
    rootEntries?: string[]
    orcaProject?: { displayName: string; id: string }
    workItemId: string
    identifier: string
    title: string
    workspacePath: string | null
    status: string
    reason: string
  }[]
}
export type Job = {
  id: string
  status: string
  completedCount: number
  totalCount: number
  error: string | null
  result: {
    cleanedCount: number
    failedCount: number
    warnings?: string[]
    results: {
      releasedBytes?: number
      removed?: { path: string; bytes: number }[]
      skipped?: { path: string; reason: string }[]
      identifier: string
      status: 'cleaned' | 'skipped' | 'failed'
      message: string
    }[]
  } | null
}
