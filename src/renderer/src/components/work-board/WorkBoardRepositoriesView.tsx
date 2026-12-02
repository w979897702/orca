// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import { useState } from 'react'
import { GitBranch, FolderOpen, Plus, Pencil, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Action, BoardDialog } from './work-board-actions'
import { boardRpc, type Repository } from './work-board-rpc'
type Refresh = { refresh: () => Promise<void> }
function RepositoryForm({
  repo,
  close,
  refresh
}: { repo?: Repository; close: () => void } & Refresh) {
  const t = useTranslate()
  const [local, setLocal] = useState(true),
    [name, setName] = useState(repo?.name ?? ''),
    [branch, setBranch] = useState(repo?.defaultBranch ?? ''),
    [path, setPath] = useState(''),
    [url, setUrl] = useState('')
  const title = repo
    ? t('workBoard.native.editRepo', 'Edit repository')
    : t('workBoard.native.addRepository', 'Add repository')
  return (
    <BoardDialog
      width="repo"
      title={title}
      close={close}
      description={
        repo
          ? t('workBoard.native.editRepoHint', 'Update the display name and default branch.')
          : t(
              'workBoard.native.addRepoHint',
              'Import a local repository or cache a remote repository.'
            )
      }
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Action
            variant="default"
            disabled={
              repo
                ? !name.trim() || !branch.trim()
                : local
                  ? !path.trim()
                  : !url.trim() || !name.trim()
            }
            run={async () => {
              if (repo) {
                await boardRpc('repositories.update', {
                  id: repo.id,
                  name: name.trim(),
                  defaultBranch: branch.trim()
                })
              } else if (local) {
                await boardRpc('repositories.import', {
                  localPath: path.trim(),
                  name: name.trim() || undefined,
                  defaultBranch: branch.trim() || undefined
                })
              } else {
                await boardRpc('repositories.addRemote', {
                  remoteUrl: url.trim(),
                  name: name.trim(),
                  defaultBranch: branch.trim() || undefined
                })
              }
              close()
              await refresh()
            }}
          >
            {repo ? t('workBoard.native.save', 'Save') : title}
          </Action>
        </>
      }
    >
      {!repo && (
        <>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {[true, false].map((mode) => (
              <Button
                key={String(mode)}
                variant={local === mode ? 'outline' : 'ghost'}
                aria-pressed={local === mode}
                onClick={() => setLocal(mode)}
              >
                {mode
                  ? t('workBoard.native.importLocalRepository', 'Import local repository')
                  : t('workBoard.native.remoteCache', 'Cache remote repository')}
              </Button>
            ))}
          </div>
          {local ? (
            <div className="flex items-end gap-2">
              <label className="grid flex-1 gap-1 text-sm">
                {t('workBoard.native.localPath', 'Local path')}
                <Input value={path} onChange={(e) => setPath(e.target.value)} />
              </label>
              <Action
                run={async () => {
                  const value = await window.api.shell.pickDirectory({})
                  if (value) {
                    setPath(value)
                  }
                }}
              >
                <FolderOpen />
                {t('workBoard.native.chooseFolder', 'Browse')}
              </Action>
            </div>
          ) : (
            <label className="grid gap-1 text-sm">
              {t('workBoard.native.remoteGitURL', 'Remote Git URL')}
              <Input value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label>
          {t('workBoard.native.repositoryName', 'Repository name')}
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('workBoard.native.defaultBranch', 'Default branch')}
          <Input value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
      </div>
    </BoardDialog>
  )
}
export function WorkBoardRepositoriesView({
  repos,
  query,
  refresh
}: { repos: Repository[]; query: string } & Refresh) {
  const t = useTranslate()
  const [editing, setEditing] = useState<Repository | 'new'>(),
    [removing, setRemoving] = useState<Repository>()
  const rows = repos.filter((r) =>
    [r.name, r.remoteUrl, r.sourcePath].join(' ').toLowerCase().includes(query.toLowerCase())
  )
  const add = () => setEditing('new')
  const columns = [
    t('workBoard.native.repositories', 'Repositories'),
    t('workBoard.native.source', 'Source'),
    t('workBoard.native.defaultBranch', 'Default branch'),
    t('workBoard.native.remoteGitURL', 'Remote Git URL'),
    t('workBoard.native.localPath', 'Local path'),
    t('workBoard.native.actions', 'Actions')
  ]
  return (
    <section className="mx-auto max-w-[1380px] space-y-4">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">
            {t('workBoard.native.repoDirectory', 'Repository directory')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('workBoard.native.repoCount', '{{count}} repositories', { count: repos.length })}
          </p>
        </div>
        <Button onClick={add}>
          <Plus />
          {t('workBoard.native.addRepository', 'Add repository')}
        </Button>
      </header>
      <div className="overflow-x-auto rounded-xl border bg-card">
        {rows.length ? (
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-3 py-3">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary font-semibold">
                        {r.name.slice(0, 1).toUpperCase()}
                      </span>
                      <strong className="truncate" title={r.name}>
                        {r.name}
                      </strong>
                    </div>
                  </td>
                  <td className="px-3">
                    <Badge variant="secondary">
                      {r.sourceType === 'managed'
                        ? t('workBoard.native.managed', 'Managed cache')
                        : t('workBoard.native.localRepo', 'Local repository')}
                    </Badge>
                  </td>
                  <td className="truncate px-3">
                    <GitBranch className="mr-1 inline size-3" />
                    {r.defaultBranch}
                  </td>
                  {[r.remoteUrl, r.sourcePath].map((v, i) => (
                    <td
                      key={i}
                      className="truncate px-3 font-mono text-xs text-muted-foreground"
                      title={v}
                    >
                      {v || '—'}
                    </td>
                  ))}
                  <td className="px-3">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={t('workBoard.native.edit', 'Edit')}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={t('workBoard.native.unregisterRepository', 'Remove registration')}
                      onClick={() => setRemoving(r)}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="grid justify-items-center gap-3 p-10">
            <FolderOpen />
            <p>{t('workBoard.native.noRepos', 'No matching repositories')}</p>
            {!repos.length && (
              <Button onClick={add}>
                {t('workBoard.native.addFirst', 'Add the first repository')}
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <RepositoryForm
          repo={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          refresh={refresh}
        />
      )}
      {removing && (
        <BoardDialog
          security
          title={t('workBoard.native.unregisterTitle', 'Remove registration for {{name}}?', {
            name: removing.name
          })}
          description={t(
            'workBoard.native.unregisterDescription',
            'The repository files will stay on disk.'
          )}
          close={() => setRemoving(undefined)}
          footer={
            <>
              <Button variant="outline" onClick={() => setRemoving(undefined)}>
                {t('workBoard.native.cancelDialog', 'Cancel')}
              </Button>
              <Action
                variant="destructive"
                run={async () => {
                  await boardRpc('repositories.remove', { id: removing.id })
                  setRemoving(undefined)
                  await refresh()
                }}
              >
                {t('workBoard.native.unregisterRepository', 'Remove registration')}
              </Action>
            </>
          }
        >
          {removing.sourcePath}
        </BoardDialog>
      )}
    </section>
  )
}
