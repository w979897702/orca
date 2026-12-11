import { trackBoardUsage, boardRpc, type Preview, type Job } from './work-board-rpc'
// @protected-copy scope=file
import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import { useTranslate } from '@/i18n/use-translate'
import { Action, BoardDialog } from './work-board-actions'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { RotateCw } from 'lucide-react'
type Refresh = { refresh: () => Promise<void> }
export function Cleanup({
  refresh,
  workItemId,
  compact
}: Refresh & { compact?: boolean; workItemId?: string }) {
  const t = useTranslate()

  const [preview, setPreview] = useState<Preview>(),
    [job, setJob] = useState<Job>(),
    [error, setError] = useState('')
  const [open, setOpen] = useState(false)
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
  }, [jobId, refresh, t])
  async function inspect() {
    setBusy(true)
    setError('')
    setForced([])
    setPreview(undefined)
    try {
      setPreview(
        await boardRpc('cleanup.preview', {
          workItemId,
          includeIosCaches: true,
          includeResiduals: true,
          includeOrcaProjects: true,
          rootContents: true
        })
      )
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
      <Action
        size={compact ? 'xs' : undefined}
        variant={compact ? 'ghost' : undefined}
        run={async () => {
          trackBoardUsage('openCleanup')
          setOpen(true)
          if (!job) {
            await inspect()
          }
        }}
      >
        {workItemId
          ? t('workBoard.native.workspaceCleanupPreview', 'Workspace cleanup preview')
          : t('workBoard.native.cleanEnvironment', 'Clean environments')}
      </Action>
      {open && (
        <BoardDialog
          security
          width="cleanup"
          title={t('workBoard.native.workspaceCleanupPreview', 'Workspace cleanup preview')}
          description={t(
            'workBoard.native.cleanupHelp',
            'Review the workspace paths and files before cleaning.'
          )}
          close={() => {
            if (!busy) {
              setOpen(false)
            }
          }}
          footer={
            <>
              <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                {job
                  ? t('workBoard.native.closeDialog', 'Close')
                  : t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>
              <Action disabled={waiting} run={inspect}>
                <RotateCw />
                {t('workBoard.native.inspectAgain', 'Refresh preview')}
              </Action>
              {preview && (
                <Action
                  variant="destructive"
                  disabled={waiting || !selected.length}
                  run={async () => {
                    setBusy(true)
                    setError('')
                    try {
                      const r = await boardRpc('cleanup.execute', {
                        previewId: preview.previewId,
                        forceWorkspaceIds: forced
                      })
                      setJob(r.job)
                      setPreview(undefined)
                      setOpen(false)
                      toast(t('workBoard.native.cleanupAccepted', 'Cleanup request accepted'))
                    } catch (e) {
                      setError(String(e))
                    }
                    setBusy(false)
                  }}
                >
                  {t('workBoard.native.confirmClean', 'Clean {{count}} ({{force}} forced)', {
                    count: selected.length,
                    force: forced.length
                  })}
                </Action>
              )}
            </>
          }
        >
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
                {Object.entries(labels).map(([status, label]) => (
                  <span key={status}>
                    {label} <b>{eligible.filter((e) => e.status === status).length}</b>
                  </span>
                ))}
                <span>
                  {t('workBoard.native.otherSkipped', 'Other skipped')} <b>{skipped.length}</b>
                </span>
              </div>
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
                    'Permanently delete {{count}} extra root entries, including hidden files. Only AGENTS.md is retained.',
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
              {eligible.map((e) => (
                <article
                  key={e.workItemId}
                  className="space-y-1.5 rounded-xl border bg-card p-3 text-sm"
                >
                  <header className="flex flex-wrap items-center gap-2">
                    <strong className="mr-auto">
                      {e.identifier} · {e.title}
                    </strong>
                    <Badge variant="secondary">{labels[e.status]}</Badge>
                    {e.workspacePath && (
                      <Action
                        run={async () => {
                          const r = await window.api.shell.openInExternalEditor({
                            path: e.workspacePath!,
                            ownerHostId: 'local',
                            builtInEditorId: 'zed'
                          })
                          if (!r.ok) {
                            throw new Error(r.reason)
                          }
                        }}
                      >
                        {t('workBoard.native.openInZed', 'Open in Zed')}
                      </Action>
                    )}
                  </header>
                  <code className="break-all text-xs text-muted-foreground">{e.workspacePath}</code>
                  <p>{e.reason}</p>
                  {!!e.dirtyRepositories?.length && (
                    <p>
                      {labels.dirty} · {e.dirtyRepositories.join(' · ')}
                    </p>
                  )}
                  {e.iosCaches?.map((c) => (
                    <p key={c.path} className="break-all text-xs">
                      {t('workBoard.native.iosCache', 'iOS build cache')} ·{' '}
                      {c.bytes !== null &&
                        t('workBoard.native.cacheSize', '{{size}} GB', {
                          size: (c.bytes / 1e9).toFixed(2)
                        })}{' '}
                      ·{c.path} {c.reason}
                    </p>
                  ))}
                  {e.residuals?.map((r) => (
                    <p key={r.worktreePath} className="break-all text-xs">
                      {r.worktreePath}
                    </p>
                  ))}
                  {!!e.rootEntries?.length && (
                    <p className="break-all text-xs">
                      {t('workBoard.native.rootExtras', 'Extra root entries')} ·{' '}
                      {e.rootEntries.join(' · ')}
                    </p>
                  )}
                  {e.orcaProject && (
                    <p className="text-xs">
                      {t('workBoard.native.localProject', 'Local Orca project')} ·{' '}
                      {e.orcaProject.displayName || e.orcaProject.id}
                    </p>
                  )}
                  {e.status !== 'ready' && e.workspaceId && (
                    <label className="flex items-center gap-2 border-t pt-2 text-destructive">
                      <Checkbox
                        disabled={busy}
                        checked={forced.includes(e.workspaceId)}
                        onCheckedChange={(v) =>
                          setForced((prev) =>
                            v === true
                              ? [...prev, e.workspaceId!]
                              : prev.filter((id) => id !== e.workspaceId)
                          )
                        }
                      />
                      {e.status === 'dirty'
                        ? t('workBoard.native.forceDirty', 'Permanently delete uncommitted changes')
                        : t(
                            'workBoard.native.forceResidual',
                            'Permanently delete the listed directories and their contents'
                          )}
                    </label>
                  )}
                </article>
              ))}
              {!!skipped.length && (
                <details className="rounded-xl border bg-card px-3 text-sm">
                  <summary className="cursor-pointer py-3 font-medium">
                    {t(
                      'workBoard.native.skippedEntries',
                      'Skipped ({{count}}, including missing or cleaned workspaces)',
                      { count: skipped.length }
                    )}
                  </summary>
                  {skipped.map((e) => (
                    <p key={e.workItemId} className="border-t py-1.5 text-xs">
                      {e.identifier} · {e.title} · {e.reason}
                    </p>
                  ))}
                </details>
              )}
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
