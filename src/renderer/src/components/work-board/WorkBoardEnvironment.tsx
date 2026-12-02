import { Cleanup } from './WorkBoardCleanup'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { CSSProperties } from 'react'
import { Code2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Action, BoardDialog } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'
type Refresh = { refresh: () => Promise<void> }
export function OpenZed({ space, compact = false }: { space: Workspace; compact?: boolean }) {
  const t = useTranslate()
  return (
    <Action
      disabled={space.workspaceAvailable === false}
      title={t('workBoard.native.openInZed', 'Open in Zed')}
      variant={compact ? 'ghost' : 'outline'}
      size={compact ? 'icon-sm' : 'sm'}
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
      {compact ? <Code2 /> : t('workBoard.native.openInZed', 'Open in Zed')}
    </Action>
  )
}
function WorkspaceActions({ space, refresh }: { space: Workspace } & Refresh) {
  const t = useTranslate()

  return (
    <div className="flex flex-wrap gap-2">
      <Action run={() => window.api.shell.openPath(space.workspacePath, 'local')}>
        {t('workBoard.native.openFolder', 'Open folder')}
      </Action>
      <OpenZed space={space} />
      <Action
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

  const labels = useSpaceStatuses()
  const [open, setOpen] = useState(false)
  const [branches, setBranches] = useState<Record<string, string>>({})
  const options = data.repos.filter(
    (r) => !space?.repositories.some((s) => s.repositoryId === r.id)
  )
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-3">
      <h3 className="font-semibold">
        {t('workBoard.native.dedicatedWorkspace', 'Dedicated workspace')}
      </h3>
      {space && (
        <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
          {space.repositories.map((repo) => (
            <span key={repo.repositoryId} className="rounded border px-1.5 py-0.5">
              {repo.name}
            </span>
          ))}
        </div>
      )}
      {space && (
        <code className="break-all text-xs text-muted-foreground">{space.workspacePath}</code>
      )}
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t('workBoard.native.manageEnvironment', 'Manage environment')}
      </Button>
      {open && (
        <BoardDialog
          width="environment"
          title={t('workBoard.native.manageEnvironment', 'Manage environment')}
          description={space?.name ?? item.title}
          close={() => setOpen(false)}
          footer={
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('workBoard.native.closeDialog', 'Close')}
            </Button>
          }
        >
          <div className="grid gap-3 text-sm">
            {space && (
              <>
                <div>
                  {space.name} · {labels[space.status] ?? space.status}
                </div>
                <code className="break-all text-xs">{space.workspacePath}</code>
                <WorkspaceActions space={space} refresh={refresh} />
                {item.status === 'done' && <Cleanup workItemId={item.id} refresh={refresh} />}
                {space.repositories.map((r) => (
                  <div className="flex items-center justify-between" key={r.repositoryId}>
                    {r.name} · {r.baseBranch}
                    <Action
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
                  </div>
                ))}
              </>
            )}
            {!space?.archivedAt && (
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
                {(!space || options.length > 0) && (
                  <Action
                    disabled={!!space && !Object.keys(branches).length}
                    run={async () => {
                      const repositories = options
                        .filter((r) => r.id in branches)
                        .map((r) => ({ repositoryId: r.id, baseBranch: branches[r.id] }))
                      try {
                        if (space) {
                          for (const r of repositories) {
                            await boardRpc('workspace.repository.add', { id: space.id, ...r })
                          }
                        } else {
                          await boardRpc('workspace.prepare', {
                            id: item.id,
                            ifVersion: item.version,
                            repositories
                          })
                        }
                      } finally {
                        await refresh()
                      }
                      setBranches({})
                    }}
                  >
                    {space
                      ? t('workBoard.native.addSelectedRepositories', 'Add selected repositories')
                      : t('workBoard.native.prepareWorkspace', 'Prepare workspace')}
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
