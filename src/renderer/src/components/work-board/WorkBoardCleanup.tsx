import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { formatBytes } from '#shared/text/format-bytes'
import { trackBoardUsage, boardRpc, type Preview, type Job } from './work-board-rpc'
// @protected-copy scope=file
import { useState, useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Action, BoardDialog, openCompletedCleanup } from './work-board-actions'
import { Button } from '@/components/ui/button'
import { CleanupEntries } from './WorkBoardCleanupEntries'
import { RotateCw } from 'lucide-react'
// 同一窗口的所有入口共用后台任务，关闭弹窗或离开看板不会中断通知。
let runningJob: Job | undefined
let activeStop: (() => void) | undefined
const listeners = new Set<() => void>()
function subscribeToJob(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function publishJob(job?: Job) {
  runningJob = job
  listeners.forEach((listener) => listener())
}
function watchJob(
  job: Job,
  cache: boolean,
  t: Translate,
  refresh: Refresh['refresh'],
  onReleased: (result: string) => void
) {
  activeStop?.()
  publishJob(job)
  let stopped = false
  let reported = false
  const stop = installWindowVisibilityTimeoutPoller({
    getDelayMs: () => 1000,
    run: async () => {
      let current: Job | null
      try {
        current = (await boardRpc('cleanup.job', { id: job.id })).job
        reported = false
      } catch (e) {
        if (!stopped && !reported) {
          toast.error(String(e))
          reported = true
        }
        return
      }
      if (stopped) {
        return
      }
      if (current?.status === 'running') {
        publishJob(current)
        return
      }
      stop()
      activeStop = undefined
      publishJob()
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
        onReleased(result)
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
  })
  activeStop = () => {
    stopped = true
    stop()
  }
}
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
  const [inspecting, setInspecting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const request = useRef<string | undefined>(undefined)
  const job = useSyncExternalStore(subscribeToJob, () => (open ? runningJob : undefined))
  const cancelPreview = useCallback(() => {
    const requestId = request.current
    request.current = undefined
    if (requestId) {
      void boardRpc('cleanup.previewCancel', { requestId }).catch((error) => {
        console.warn('无法取消环境清理预检', error)
      })
    }
  }, [])
  function close() {
    if (submitting) {
      return
    }
    cancelPreview()
    setOpen(false)
    setPreview(undefined)
    setError('')
    setInspecting(false)
  }
  const inspect = useCallback(
    async (next: boolean) => {
      cancelPreview()
      const requestId = createNonSecureContextUuid()
      request.current = requestId
      setCache(next)
      setInspecting(true)
      setError('')
      setForced([])
      setPreview(undefined)
      try {
        const mode = next ? 'cache' : 'full'
        const checked = await boardRpc('cleanup.preview', {
          requestId,
          workItemId,
          mode,
          includeIosCaches: true,
          includeResiduals: !next,
          includeOrcaProjects: !next,
          rootContents: !next
        })
        if (request.current !== requestId) {
          return
        }
        if (!checked.previewId || checked.mode !== mode) {
          setError(
            t('workBoard.native.cleanupUnsupported', 'Update Orca to use this cleanup mode.')
          )
        } else {
          setPreview(checked)
        }
      } catch (e) {
        if (request.current === requestId) {
          setError(String(e))
        }
      }
      if (request.current === requestId) {
        request.current = undefined
        setInspecting(false)
      }
    },
    [workItemId, t, cancelPreview]
  )
  const jobId = job?.id
  useEffect(() => {
    if (open && !jobId) {
      void inspect(cacheOnly)
    }
    return cancelPreview
  }, [open, jobId, cacheOnly, inspect, cancelPreview])
  async function execute(mode: 'full' | 'cache' | 'shells') {
    if (!preview?.previewId || submitting || runningJob) {
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const r = await boardRpc('cleanup.execute', {
        previewId: preview.previewId,
        mode,
        forceWorkspaceIds: mode === 'full' ? forced : []
      })
      watchJob(r.job, mode === 'cache', t, refresh, setReleased)
      setPreview(undefined)
      setOpen(false)
      toast(t('workBoard.native.cleanupAccepted', 'Cleanup request accepted'))
    } catch (e) {
      setError(String(e))
    }
    setSubmitting(false)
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
  const waiting = submitting || Boolean(job)
  return (
    <>
      {!autoOpen && (
        <Action
          size={compact ? 'xs' : undefined}
          variant={compact ? 'ghost' : undefined}
          run={async () => {
            trackBoardUsage('openCleanup')
            setOpen(true)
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
          busy={submitting}
          close={close}
          footer={
            <>
              <Button size="sm" variant="ghost" disabled={submitting} onClick={close}>
                {job
                  ? t('workBoard.native.closeDialog', 'Close')
                  : t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={waiting}
                onClick={() => void inspect(cache)}
              >
                <RotateCw />
                {t('workBoard.native.inspectAgain', 'Refresh preview')}
              </Button>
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
          {inspecting && !job && <p role="status">{t('workBoard.native.checking', 'Checking…')}</p>}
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
              <CleanupEntries
                {...{ eligible, skipped, cache, labels, forced, setForced, submitting }}
              />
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
