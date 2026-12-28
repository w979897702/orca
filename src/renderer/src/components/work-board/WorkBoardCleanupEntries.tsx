// @protected-copy scope=file
import { formatBytes } from '../../../../shared/text/format-bytes'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import type { Dispatch, SetStateAction } from 'react'
import { Action } from './work-board-actions'
import type { Preview } from './work-board-rpc'
export function CleanupEntries({
  eligible,
  skipped,
  cache,
  labels,
  forced,
  setForced,
  submitting
}: {
  eligible: Preview['entries']
  skipped: Preview['entries']
  cache: boolean
  labels: Record<string, string>
  forced: string[]
  setForced: Dispatch<SetStateAction<string[]>>
  submitting: boolean
}) {
  const t = useTranslate()
  return (
    <>
      {eligible.map((e) => {
        const { workspaceId, workspacePath } = e
        return (
          <article key={e.workItemId} className="space-y-1.5 rounded-xl border bg-card p-3 text-sm">
            <header className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto">
                {e.identifier} · {e.title}
              </strong>
              <Badge variant="secondary">{labels[e.status]}</Badge>
              {workspacePath && (
                <Action
                  run={async () => {
                    const r = await window.api.shell.openInExternalEditor({
                      path: workspacePath,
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
            <code className="break-all text-xs text-muted-foreground">{workspacePath}</code>
            <p className="font-medium">
              {cache
                ? t(
                    'workBoard.native.diskEstimate',
                    'About {{total}} used · {{cache}} of build outputs can be removed',
                    {
                      total:
                        e.totalBytes === null
                          ? t('workBoard.native.unknownSize', 'Unknown')
                          : formatBytes(e.totalBytes),
                      cache: formatBytes(e.cacheBytes)
                    }
                  )
                : e.totalBytes === null
                  ? (e.skippedArtifacts.find((a) => a.path === workspacePath)?.reason ??
                    t('workBoard.native.unknownSize', 'Unknown'))
                  : t(
                      'workBoard.native.stillOnDisk',
                      'Local environment still uses about {{size}}',
                      {
                        size: formatBytes(e.totalBytes)
                      }
                    )}
            </p>
            {!cache && <p>{e.reason}</p>}
            {e.overdue && (e.unpublished.length > 0 || e.dirtyRepositories?.length) ? (
              <p className="rounded-md bg-status-warning-background px-2 py-1 text-xs text-status-warning-foreground">
                {t(
                  'workBoard.native.oldDirty',
                  'Completed over 3 days ago. Changes or unverified pushes prevent automatic removal.'
                )}{' '}
                {e.unpublished.length > 0 &&
                  t('workBoard.native.notPushed', 'Push unverified · {{names}}', {
                    names: e.unpublished.join(' / ')
                  })}
              </p>
            ) : null}
            {cache &&
              e.artifacts.map((a) => (
                <p className="break-all text-xs" key={a.path}>
                  {formatBytes(a.bytes)} · {a.path}
                </p>
              ))}
            {e.skippedArtifacts.length > 0 && (
              <details className="text-xs">
                <summary>
                  {t('workBoard.native.skippedFiles', 'Protected or inaccessible paths')}
                </summary>
                {e.skippedArtifacts.map((a) => (
                  <p className="break-all" key={a.path}>
                    {a.path} · {a.reason}
                  </p>
                ))}
              </details>
            )}
            {!!e.dirtyRepositories?.length && (
              <p>
                {labels.dirty} · {e.dirtyRepositories.join(' · ')}
              </p>
            )}
            {e.iosCaches?.map((c) => (
              <p key={c.path} className="break-all text-xs">
                {t('workBoard.native.iosCache', 'iOS build cache')} ·{' '}
                {c.bytes !== null && <>{formatBytes(c.bytes)} · </>}
                {c.path} {c.reason}
              </p>
            ))}
            {e.residuals?.map((r) => (
              <p key={r.worktreePath} className="break-all text-xs">
                {r.worktreePath} · {formatBytes(r.bytes)}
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
            {e.status !== 'ready' && workspaceId && (
              <label className="flex items-center gap-2 border-t pt-2 text-destructive">
                <Checkbox
                  disabled={submitting}
                  checked={forced.includes(workspaceId)}
                  onCheckedChange={(v) =>
                    setForced((prev) =>
                      v === true ? [...prev, workspaceId] : prev.filter((id) => id !== workspaceId)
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
        )
      })}
      {cache && !eligible.length && (
        <p>{t('workBoard.native.cacheEmpty', 'No build outputs can be safely removed')}</p>
      )}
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
              {e.identifier} · {e.title} · {e.reason}{' '}
              {e.totalBytes !== null && formatBytes(e.totalBytes)}{' '}
              {e.skippedArtifacts.map((a) => a.reason).join(' · ')}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
