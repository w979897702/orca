import { formatBytes } from '../../../../shared/text/format-bytes'
import { trackBoardUsage, boardRpc, type Preview, type Job } from './work-board-rpc'
// @protected-copy scope=file
import { useState, useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import { useTranslate } from '@/i18n/use-translate'
import { Action, BoardDialog, openCompletedCleanup } from './work-board-actions'
import { Button } from '@/components/ui/button'
import { CleanupEntries } from './WorkBoardCleanupEntries'
import { RotateCw } from 'lucide-react'
type Refresh = { refresh: () => Promise<void> }
export function CompletedCleanup({ refresh }: Refresh) {
  const [request, setRequest] = useState<{ id: string; at: number }>()
  useEffect(() => {
    const handler = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === 'string') {
        setRequest({ id: event.detail, at: Date.now() })
      }
    }
    window.addEventListener(openCompletedCleanup, handler)
    return () => window.removeEventListener(openCompletedCleanup, handler)
  }, [])
  return request ? (
    <Cleanup key={request.at} refresh={refresh} workItemId={request.id} autoOpen />
  ) : null
}

export function Cleanup({
  refresh,
  workItemId,
  compact,
  cacheOnly = false,
  autoOpen = false
}: Refresh & { cacheOnly?: boolean; autoOpen?: boolean; compact?: boolean; workItemId?: string }) {
  const t = useTranslate()

  const [preview, setPreview] = useState<Preview>(),
    [job, setJob] = useState<Job>(),
    [error, setError] = useState('')
  const [open, setOpen] = useState(autoOpen)
  const [cache, setCache] = useState(cacheOnly)
  const [released, setReleased] = useState<string>()
  const cacheLabel = t('workBoard.native.pruneBuild', 'Clean build outputs only')
  const cacheHelp = t(
    'workBoard.native.pruneKeep',
    'Keep code and worktrees. Only rebuildable outputs will be removed.'
  )
  const fullLabel = t('workBoard.native.fullEnvironment', 'Remove environments')
  const [forced, setForced] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const jobId = job?.id
  useEffect(() => {
    if (!jobId) {
      return
    }
    const params = { id: jobId }
    let canceled = false
    async function poll() {
      let current: Job | null
      try {
        current = (await boardRpc('cleanup.job', params)).job
      } catch (e) {
        if (!canceled) {
          setError(String(e))
        }
        return
      }
      if (canceled) {
        return
      }
      setError('')
      if (current?.status === 'running') {
        setJob(current)
        return
      }
      setJob(undefined)
      setOpen(false)
      if (!current) {
        toast.error(t('workBoard.native.cleanupJobWasNotFound', 'Cleanup job was not found'))
      } else if (current.status !== 'completed' || (current.result?.failedCount ?? 0) > 0) {
        const failed = current.result?.results.find((entry) => entry.status === 'failed')
        toast.error(t('workBoard.native.cleanupFailed', 'Environment cleanup failed'), {
          description: current.error || (failed && `${failed.identifier} · ${failed.message}`)
        })
      } else if (cache && current.result) {
        const bytes = current.result.results.reduce((n, r) => n + (r.releasedBytes ?? 0), 0)
        const skipped = current.result.results.flatMap((r) => r.skipped ?? [])
        const result = t('workBoard.native.pruneResult', 'Freed {{size}} · {{count}} skipped', {
          size: formatBytes(bytes),
          count: skipped.length
        })
        setReleased(result)
        toast.success(result, { description: skipped[0]?.reason })
      } else {
        toast.success(
          t('workBoard.native.cleanupCompleted', 'Cleanup complete · cleaned {{count}}', {
            count: current.result?.cleanedCount ?? 0
          })
        )
      }
      await refresh()
    }
    const stopPolling = installWindowVisibilityTimeoutPoller({ run: poll, getDelayMs: () => 1000 })
    return () => {
      canceled = true
      stopPolling()
    }
  }, [jobId, refresh, t, cache])
  const inspect = useCallback(
    async (next: boolean) => {
      setCache(next)
      setBusy(true)
      setError('')
      setForced([])
      setPreview(undefined)
      try {
        const mode = next ? 'cache' : 'full'
        const checked = await boardRpc('cleanup.preview', {
          workItemId,
          mode,
          includeIosCaches: true,
          includeResiduals: !next,
          includeOrcaProjects: !next,
          rootContents: !next
        })
        if (!checked.previewId || checked.mode !== mode) {
          setError(
            t('workBoard.native.cleanupUnsupported', 'Update Orca to use this cleanup mode.')
          )
        } else {
          setPreview(checked)
        }
      } catch (e) {
        setError(String(e))
      }
      setBusy(false)
    },
    [workItemId, t]
  )
  useEffect(() => {
    if (autoOpen) {
      void inspect(false)
    }
  }, [autoOpen, inspect])
  async function execute(mode: 'full' | 'cache' | 'shells') {
    if (!preview?.previewId) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const r = await boardRpc('cleanup.execute', {
        previewId: preview.previewId,
        mode,
        forceWorkspaceIds: mode === 'full' ? forced : []
      })
      setJob(r.job)
      setPreview(undefined)
      setOpen(false)
      toast(t('workBoard.native.cleanupAccepted', 'Cleanup request accepted'))
    } catch (e) {
      setError(String(e))
    }
    setBusy(false)
  }
  const eligible = (preview?.entries ?? []).filter((e) =>
    ['ready', 'dirty', 'residual'].includes(e.status)
  )
  const skipped = (preview?.entries ?? []).filter(
    (e) => !['ready', 'dirty', 'residual'].includes(e.status)
  )
  const selected = eligible.filter(
    (e) => e.status === 'ready' || (e.workspaceId && forced.includes(e.workspaceId))
  )
  const projects = selected.flatMap((e) =>
    e.orcaProject ? [e.orcaProject.displayName || e.orcaProject.id] : []
  )
  const roots = preview?.rootContents
    ? selected.reduce((n, e) => n + (e.rootEntries?.length ?? 0), 0)
    : 0
  const dirty = eligible.filter((e) => e.status === 'dirty').length
  const labels: Record<string, string> = {
    ready: t('workBoard.native.safeCleanup', 'Safe to clean'),
    dirty: t('workBoard.native.dirtyCleanup', 'Uncommitted changes'),
    residual: t('workBoard.native.residualCleanup', 'Residual directories')
  }
  const alertClass =
    'rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive'
  const waiting = busy || job?.status === 'running'
  return (
    <>
      {!autoOpen && (
        <Action
          size={compact ? 'xs' : undefined}
          variant={compact ? 'ghost' : undefined}
          run={async () => {
            trackBoardUsage('openCleanup')
            setOpen(true)
            if (!job) {
              await inspect(cacheOnly)
            }
          }}
        >
          {cacheOnly
            ? cacheLabel
            : workItemId
              ? t('workBoard.native.workspaceCleanupPreview', 'Workspace cleanup preview')
              : t('workBoard.native.cleanEnvironment', 'Clean environments')}
        </Action>
      )}
      {released !== undefined && cacheOnly && (
        <p role="status" className="text-xs text-muted-foreground">
          {released}
        </p>
      )}
      {open && (
        <BoardDialog
          security
          width="cleanup"
          title={
            cache
              ? t('workBoard.native.cachePreview', 'Preview build outputs')
              : t('workBoard.native.workspaceCleanupPreview', 'Workspace cleanup preview')
          }
          description={
            cache
              ? cacheHelp
              : t(
                  'workBoard.native.cleanupHelp',
                  'Review the workspace paths and files before cleaning.'
                )
          }
          close={() => {
            if (!busy) {
              setOpen(false)
            }
          }}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                {job
                  ? t('workBoard.native.closeDialog', 'Close')
                  : t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>
              <Action disabled={waiting} run={() => inspect(cache)}>
                <RotateCw />
                {t('workBoard.native.inspectAgain', 'Refresh preview')}
              </Action>
              {preview && (
                <Action
                  variant="destructive"
                  disabled={waiting || !selected.length}
                  run={() => execute(cache ? 'cache' : 'full')}
                >
                  {cache
                    ? t('workBoard.native.pruneConfirm', 'Remove build outputs · {{size}}', {
                        size: formatBytes(selected.reduce((n, e) => n + e.cacheBytes, 0))
                      })
                    : t('workBoard.native.confirmClean', 'Clean {{count}} ({{force}} forced)', {
                        count: selected.length,
                        force: forced.length
                      })}
                </Action>
              )}
            </>
          }
        >
          {!cacheOnly && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={!cache ? 'secondary' : 'outline'}
                aria-pressed={!cache}
                disabled={waiting}
                onClick={() => void inspect(false)}
              >
                {fullLabel}
              </Button>
              <Button
                size="sm"
                variant={cache ? 'secondary' : 'outline'}
                aria-pressed={cache}
                disabled={waiting}
                onClick={() => void inspect(true)}
              >
                {cacheLabel}
              </Button>
            </div>
          )}
          {!cache && (
            <p className="text-xs text-muted-foreground">
              {t(
                'workBoard.native.fullHelp',
                'Removes worktrees and folders containing only a managed AGENTS.md.'
              )}
            </p>
          )}
          {error && (
            <div role="alert" className={alertClass}>
              {error}
            </div>
          )}
          {busy && !preview && !job && (
            <p role="status">{t('workBoard.native.checking', 'Checking…')}</p>
          )}
          {preview && (
            <>
              <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-muted px-3 py-2 text-xs">
                {Object.entries(labels)
                  .filter(([status]) => !cache || status === 'ready')
                  .map(([status, label]) => (
                    <span key={status}>
                      {label} <b>{eligible.filter((e) => e.status === status).length}</b>
                    </span>
                  ))}
                <span>
                  {t('workBoard.native.otherSkipped', 'Other skipped')} <b>{skipped.length}</b>
                </span>
              </div>
              {!cache && preview.shells.length > 0 && (
                <section className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
                  <p className="mr-auto text-xs text-muted-foreground">
                    {t(
                      'workBoard.native.shellHelp',
                      'Only managed AGENTS.md files remain. Work history and chats are preserved.'
                    )}
                  </p>
                  <Action disabled={waiting} run={() => execute('shells')}>
                    {t('workBoard.native.shellCleanup', 'Remove {{count}} leftover folders', {
                      count: preview.shells.length
                    })}
                  </Action>
                </section>
              )}
              {preview.orcaWarning && (
                <div role="alert" className={alertClass}>
                  {preview.orcaWarning}
                </div>
              )}
              {projects.length > 0 && (
                <div className={alertClass}>
                  {t('workBoard.native.removeProjects', 'Local Orca projects to remove')}（
                  {projects.length}） · {projects.join(' · ')}
                </div>
              )}
              {roots > 0 && (
                <div className={alertClass}>
                  {t(
                    'workBoard.native.rootWarning',
                    'Permanently delete {{count}} extra root entries, including hidden files.',
                    { count: roots }
                  )}
                </div>
              )}
              {dirty > 0 && (
                <p className={alertClass}>
                  {t(
                    'workBoard.native.dirtyWarning',
                    'Forced cleanup permanently deletes uncommitted changes and untracked files.'
                  )}
                </p>
              )}
              {!preview.entries.length && (
                <p>{t('workBoard.native.noWorkspacesToClean', 'No workspaces to clean')}</p>
              )}
              <CleanupEntries {...{ eligible, skipped, cache, labels, forced, setForced, busy }} />
            </>
          )}
          {job && (
            <>
              <p role="status">
                {job.status === 'running'
                  ? t('workBoard.native.inProgress', 'In progress')
                  : job.status === 'completed'
                    ? t('workBoard.native.finished', 'Finished')
                    : t('workBoard.native.failed', 'Failed')}{' '}
                · {job.completedCount}/{job.totalCount}
              </p>
              <progress className="w-full" value={job.completedCount} max={job.totalCount || 1} />
              {job.error && <p className={alertClass}>{job.error}</p>}
              {job.result?.results.map((r) => (
                <article key={r.identifier} className="rounded-xl border bg-card p-3 text-sm">
                  <strong>{r.identifier}</strong>
                  <p>{r.message}</p>
                </article>
              ))}
            </>
          )}
        </BoardDialog>
      )}
    </>
  )
}
