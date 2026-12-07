import { collapseHomePath } from '../../../../shared/skills/bundled/bundled-skill-locations'
import { Cleanup } from './WorkBoardCleanup'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { CSSProperties, ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { withBoardActionCleanup, Action, BoardDialog } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'
type Refresh = { refresh: () => Promise<void> }
function OpenZed({ space, detail }: { space: Workspace; detail?: boolean }) {
  const t = useTranslate()
  return (
    <Action
      disabled={space.workspaceAvailable === false}
      title={t('workBoard.native.openInZed', 'Open in Zed')}
      variant={detail ? 'secondary' : 'outline'}
      size={detail ? 'xs' : 'sm'}
      run={async () => {
        const r = await window.api.shell.openInExternalEditor({
          path: space.workspacePath,
          ownerHostId: 'local',
          builtInEditorId: 'zed'
        })
        if (!r.ok) {
          throw new Error(
            t('workBoard.native.couldNotOpenZedValue0', 'Could not open Zed · {{value0}}', {
              value0: r.reason
            })
          )
        }
      }}
    >
      {t('workBoard.native.openInZed', 'Open in Zed')}
    </Action>
  )
}
function WorkspaceActions({
  space,
  refresh,
  addRepository
}: { space: Workspace; addRepository?: ReactNode } & Refresh) {
  const t = useTranslate()

  return (
    <div className="flex flex-wrap gap-2">
      <Action
        variant={addRepository ? 'secondary' : 'outline'}
        size={addRepository ? 'xs' : 'sm'}
        run={() => window.api.shell.openPath(space.workspacePath, 'local')}
      >
        {t('workBoard.native.openFolder', 'Open folder')}
      </Action>
      <OpenZed space={space} detail={!!addRepository} />
      {addRepository}
      <Action
        size={addRepository ? 'xs' : 'sm'}
        variant={addRepository ? 'ghost' : 'outline'}
        run={async () => {
          if (
            !space.archivedAt &&
            !window.confirm(
              t('workBoard.native.archiveWorkspaceValue0', 'Archive workspace “{{value0}}”?', {
                value0: space.name
              })
            )
          ) {
            return
          }
          await boardRpc(space.archivedAt ? 'workspace.restore' : 'workspace.archive', {
            id: space.id
          })
          await refresh()
        }}
      >
        {space.archivedAt
          ? t('workBoard.native.restore', 'Restore')
          : t('workBoard.native.archive', 'Archive')}
      </Action>
    </div>
  )
}
export function WorkBoardWorkspacesView({
  data,
  query,
  refresh
}: { data: BoardData; query: string } & Refresh) {
  const labels = useSpaceStatuses()
  const t = useTranslate()
  const rows = data.spaces.filter((s) =>
    (s.name + s.workspacePath).toLowerCase().includes(query.toLowerCase())
  )
  const active = rows.filter((s) => !s.archivedAt),
    archived = rows.filter((s) => s.archivedAt)
  const card = (space: Workspace) => (
    <article key={space.id} className="space-y-3 rounded-xl border bg-card p-4">
      <header className="flex flex-wrap items-center gap-2">
        <strong>{space.name}</strong>
        <Badge variant="secondary">
          {labels[space.archivedAt ? 'archived' : space.status] ?? space.status}
        </Badge>
        <div className="ml-auto">
          <WorkspaceActions space={space} refresh={refresh} />
        </div>
      </header>
      <code className="block break-all text-xs text-muted-foreground">{space.workspacePath}</code>
      <div className="flex flex-wrap gap-2">
        {space.repositories.map((r) => (
          <Badge key={r.repositoryId} variant="outline">
            {r.name} · {r.baseBranch}
          </Badge>
        ))}
        {(['android', 'ios'] as const).map((platform) => {
          const name = space[`${platform}Simulator`]
          if (!name) {
            return null
          }
          const hue = data.settings.simulatorColors?.[platform]?.[name]
          const style: CSSProperties & { '--hue'?: number } = { '--hue': hue }
          return (
            <Badge
              key={platform}
              variant={hue === undefined ? 'secondary' : 'simulator'}
              style={style}
            >
              {platform === 'ios'
                ? t('workBoard.native.iosPlatform', 'iOS')
                : t('workBoard.native.androidPlatform', 'Android')}{' '}
              · {name}
            </Badge>
          )
        })}
      </div>
    </article>
  )
  return (
    <section className="mx-auto max-w-[1380px] space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">
            {t('workBoard.native.workspaceDirectory', 'Workspace management')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('workBoard.native.workspaceCount', '{{active}} active · {{archived}} archived', {
              active: active.length,
              archived: archived.length
            })}
          </p>
        </div>
        <Cleanup refresh={refresh} />
      </header>
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">
          {t('workBoard.native.activeSpaces', 'Active workspaces')}
        </h3>
        {active.map(card)}
        {!active.length && (
          <p className="rounded-xl border p-5 text-sm text-muted-foreground">
            {t('workBoard.native.noActiveSpaces', 'No active workspaces')}
          </p>
        )}
      </section>
      <details className="space-y-3 border-t pt-4">
        <summary className="cursor-pointer text-sm font-semibold">
          {t('workBoard.native.archivedSpaces', 'Archived workspaces')}（{archived.length}）
        </summary>
        {archived.map(card)}
      </details>
    </section>
  )
}
function useSpaceStatuses() {
  const t = useTranslate()
  const labels: Record<string, string> = {
    ready: t('workBoard.native.ready', 'Ready'),
    archived: t('workBoard.native.archived', 'Archived'),
    creating: t('workBoard.native.creating', 'Creating'),
    error: t('workBoard.native.error', 'Error')
  }
  return labels
}
export function WorkEnvironment({
  data,
  workspace: space,
  item,
  refresh
}: { data: BoardData; workspace?: Workspace; item: Item } & Refresh) {
  const t = useTranslate()

  const [open, setOpen] = useState(false)
  const [branches, setBranches] = useState<Record<string, string>>({})
  const options = data.repos.filter(
    (r) => !space?.repositories.some((s) => s.repositoryId === r.id)
  )
  return (
    <section className="grid min-w-0 gap-4">
      <header className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-3.5 py-3">
        <div className="mr-auto min-w-32 flex-1">
          <h2 className="text-sm font-semibold">
            {t('workBoard.native.dedicatedWorkspace', 'Dedicated workspace')}
          </h2>
          {space && (
            <code
              title={space.workspacePath}
              className="block truncate text-xs text-muted-foreground"
            >
              {collapseHomePath(space.workspacePath, data.settings.homeDirectory ?? '')}
            </code>
          )}
        </div>
        {space ? (
          <WorkspaceActions
            space={space}
            refresh={refresh}
            addRepository={
              <Button size="toolbar" disabled={!!space.archivedAt} onClick={() => setOpen(true)}>
                ＋ {t('workBoard.native.addRepository', 'Add repository')}
              </Button>
            }
          />
        ) : (
          <Action
            variant="default"
            size="toolbar"
            run={async () => {
              await boardRpc('workspace.prepare', {
                id: item.id,
                ifVersion: item.version,
                repositories: []
              })
              await refresh()
            }}
          >
            {t('workBoard.native.prepareWorkspace', 'Prepare workspace')}
          </Action>
        )}
      </header>
      {space && (
        <table className="w-full table-fixed border-collapse text-left text-[13px]">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b [&>th]:px-2.5 [&>th]:py-2 [&>th]:font-medium">
              <th className="w-[18%]">{t('workBoard.native.repositoryName', 'Repository name')}</th>
              <th className="w-[22%]">{t('workBoard.native.baseBranch', 'Base branch')}</th>
              <th className="w-[32%]">{t('workBoard.native.workBranch', 'Work branch')}</th>
              <th className="w-[18%]">{t('workBoard.native.gitStatus', 'Git status')}</th>
              <th className="w-16 text-right">{t('workBoard.native.actions', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {space.repositories.map((r) => {
              const git = item.workspaceGitStatus?.repositories?.find(
                (g) => g.repositoryId === r.repositoryId
              )
              const dirty = git?.hasChanges
              return (
                <tr key={r.repositoryId} className="border-b [&>td]:px-2.5 [&>td]:py-2">
                  <td className="font-medium break-all">{r.name}</td>
                  <td className="font-mono text-xs break-all" title={r.baseBranch || undefined}>
                    {r.baseBranch || '-'}
                  </td>
                  <td className="font-mono text-xs break-all">
                    {r.branchName ?? space.branchName}
                  </td>
                  <td>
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
                  </td>
                  <td className="text-right">
                    <Action
                      size="xs"
                      variant="ghost"
                      disabled={!!space.archivedAt}
                      run={async () => {
                        if (
                          window.confirm(
                            t(
                              'workBoard.native.removeTheRepositoryAndItsWorktree',
                              'Remove the repository and its worktree?'
                            )
                          )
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
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {space && item.status === 'done' && <Cleanup workItemId={item.id} refresh={refresh} />}
      {open && (
        <BoardDialog
          width="environment"
          title={t('workBoard.native.addRepository', 'Add repository')}
          description={space?.name ?? item.title}
          close={() => setOpen(false)}
          footer={
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('workBoard.native.closeDialog', 'Close')}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-3 break-all text-sm">
            {space && !space.archivedAt && (
              <>
                {options.map((r) => (
                  <div key={r.id} className="flex items-center gap-2">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={r.id in branches}
                        onCheckedChange={(checked) => {
                          const next = { ...branches }
                          if (checked === true) {
                            next[r.id] = r.defaultBranch
                          } else {
                            delete next[r.id]
                          }
                          setBranches(next)
                        }}
                      />{' '}
                      {r.name}
                    </label>
                    {r.id in branches && (
                      <Input
                        aria-label={t(
                          'workBoard.native.baseBranchForValue0',
                          'Base branch for {{value0}}',
                          { value0: r.name }
                        )}
                        className="w-32"
                        value={branches[r.id]}
                        onChange={(e) => setBranches({ ...branches, [r.id]: e.target.value })}
                      />
                    )}
                  </div>
                ))}
                {options.length === 0 && (
                  <p>{t('workBoard.native.noRepos', 'No matching repositories')}</p>
                )}
                {options.length > 0 && (
                  <Action
                    disabled={!options.some((r) => r.id in branches)}
                    run={async () => {
                      const repositories = options
                        .filter((r) => r.id in branches)
                        .map((r) => ({ repositoryId: r.id, baseBranch: branches[r.id] }))
                      await withBoardActionCleanup(
                        async () => {
                          for (const r of repositories) {
                            await boardRpc('workspace.repository.add', { id: space.id, ...r })
                          }
                        },
                        async () => {
                          await refresh()
                        }
                      )
                      setBranches({})
                      setOpen(false)
                    }}
                  >
                    {t('workBoard.native.addSelectedRepositories', 'Add selected repositories')}
                  </Action>
                )}
              </>
            )}
          </div>
        </BoardDialog>
      )}
    </section>
  )
}
