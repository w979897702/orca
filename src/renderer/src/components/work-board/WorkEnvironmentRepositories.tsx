import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { useEffect } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityTimeoutPoller } from '@/lib/window-activity/window-visibility-timeout-poller'
import { Action, withBoardActionCleanup } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'

export function WorkEnvironmentRepositories({
  space,
  item,
  refresh
}: {
  space: Workspace
  item: Item
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const preparing = space.repositories.some(
    (repo) => repo.status === 'creating' || repo.status === 'pending'
  )
  useEffect(() => {
    if (!preparing) {
      return
    }
    return installWindowVisibilityTimeoutPoller({ run: refresh, getDelayMs: () => 1000 })
  }, [preparing, refresh])
  return space.repositories.map((r) => {
    const git = item.workspaceGitStatus?.repositories?.find(
      (g) => g.repositoryId === r.repositoryId
    )
    const dirty = git?.hasChanges
    const cleaned = r.status === 'cleaned'
    const branchName = r.branchName ?? space.branchName
    return (
      <dl key={r.repositoryId} data-work-repository="">
        <dt>{t('workBoard.native.repositoryName', 'Repository name')}</dt>
        <dd className="font-medium">
          {r.name}
          {r.status === 'ready' && (
            <span className="ml-2 font-normal text-muted-foreground">
              {t('workBoard.native.ready', 'Ready')}
            </span>
          )}
        </dd>
        <dt>{t('workBoard.native.baseBranch', 'Base branch')}</dt>
        <dd className="font-mono">{r.baseBranch || '-'}</dd>
        <dt>{t('workBoard.native.workBranch', 'Work branch')}</dt>
        <dd className="font-mono">{branchName}</dd>
        <dt>{t('workBoard.native.gitStatus', 'Git status')}</dt>
        <dd>
          {cleaned ? (
            t('workBoard.native.cleanedRepository', 'Worktree cleaned')
          ) : r.status === 'failed' ? (
            <span role="alert" className="text-destructive">
              {r.error || t('workBoard.native.error', 'Error')}
            </span>
          ) : r.status !== 'ready' ? (
            t('workBoard.native.creating', 'Creating')
          ) : (
            <span
              title={git?.error ?? undefined}
              className={
                dirty
                  ? 'rounded-full bg-status-warning-foreground/10 px-2 py-0.5 text-xs text-status-warning-foreground'
                  : 'text-xs text-muted-foreground'
              }
            >
              {dirty
                ? t('workBoard.native.dirtyGit', 'Uncommitted or unpushed changes')
                : dirty === false && !git?.error
                  ? t('workBoard.native.clean', 'Clean')
                  : t('workBoard.native.unknownGit', 'Git status pending')}
            </span>
          )}
        </dd>
        <dt>{t('workBoard.native.actions', 'Actions')}</dt>
        <dd className="flex flex-wrap justify-end gap-1">
          {cleaned && !space.archivedAt && item.status !== 'done' && item.status !== 'canceled' && (
            <Action
              size="xs"
              disabled={preparing}
              run={() =>
                withBoardActionCleanup(async () => {
                  await boardRpc('workspace.repository.add', {
                    id: space.id,
                    repositoryId: r.repositoryId,
                    baseBranch: r.baseBranch,
                    branchName
                  })
                }, refresh)
              }
            >
              {t('workBoard.native.restoreRepository', 'Restore repository')}
            </Action>
          )}
          <Action
            size="xs"
            variant="ghost"
            disabled={!!space.archivedAt}
            run={async () => {
              if (
                await confirm({
                  title: t(
                    'workBoard.native.removeTheRepositoryAndItsWorktree',
                    'Remove the repository and its worktree?'
                  ),
                  confirmLabel: t('workBoard.native.remove', 'Remove'),
                  confirmVariant: 'destructive'
                })
              ) {
                await boardRpc('workspace.repository.remove', {
                  id: space.id,
                  repositoryId: r.repositoryId
                })
                await refresh()
              }
            }}
          >
            {t('workBoard.native.remove', 'Remove')}
          </Action>
        </dd>
      </dl>
    )
  })
}
