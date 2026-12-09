import { useEffect, useState } from 'react'
import { Folder, GitBranch, Pin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import { Action, BoardDialog } from './work-board-actions'
import { boardRpc, type ImportableWorkspace, type Item } from './work-board-rpc'

export function WorkBoardImportWorkspaceDialog({
  close,
  imported
}: {
  close: () => void
  imported: (items: Item[], pin: boolean) => Promise<void>
}) {
  const t = useTranslate()
  const [rows, setRows] = useState<ImportableWorkspace[]>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [pin, setPin] = useState(true)
  useEffect(() => {
    let active = true
    void boardRpc('orcaWorkspaces').then(
      (result) => {
        if (active) {
          setRows(result)
        }
      },
      (e) => {
        if (active) {
          setError(String(e))
        }
      }
    )
    return () => {
      active = false
    }
  }, [])
  return (
    <BoardDialog
      width="create"
      title={t('workBoard.direct.import', 'Import workspaces')}
      description={t(
        'workBoard.direct.help',
        'Uses the original directory. No worktree is created. Deleting the Work keeps the directory.'
      )}
      close={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Action
            variant="default"
            disabled={!selected.length}
            run={async () => {
              const items = (rows ?? [])
                .filter((r) => selected.includes(r.path))
                .map((r) => ({ title: r.title, directory: r.path }))
              const created = await boardRpc('importDirect', { items })
              close()
              await imported(created, pin)
            }}
          >
            {t('workBoard.direct.submit', 'Import selected')}
          </Action>
        </>
      }
    >
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        <p>{t('workBoard.evidence.loading', 'Loading…')}</p>
      ) : rows.length ? (
        <>
          <label className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={
                selected.length === rows.length ? true : selected.length ? 'indeterminate' : false
              }
              onCheckedChange={(v) => setSelected(v === true ? rows.map((r) => r.path) : [])}
            />
            {t('workBoard.direct.all', 'Select all')}
          </label>
          <div className="divide-y rounded-md border">
            {rows.map((r) => (
              <label
                key={r.path}
                className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-accent"
              >
                <Checkbox
                  checked={selected.includes(r.path)}
                  onCheckedChange={(v) =>
                    setSelected((ids) =>
                      v === true ? [...ids, r.path] : ids.filter((id) => id !== r.path)
                    )
                  }
                />
                {r.kind === 'git' ? (
                  <GitBranch className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{r.title}</span>
                  <code title={r.path} className="block truncate text-xs text-muted-foreground">
                    {r.path}
                  </code>
                </span>
                {r.pinned && (
                  <span className="flex items-center gap-1 text-xs">
                    <Pin className="size-3" />
                    {t('workBoard.cockpit.pinned', 'Pinned')}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {r.kind === 'git'
                    ? t('settings.project.members.badgeGit', 'Git')
                    : t('workBoard.direct.folder', 'Folder')}{' '}
                  ·{' '}
                  {t('workBoard.direct.sessions', 'Sessions: {{count}}', { count: r.sessionCount })}
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('workBoard.direct.empty', 'No workspaces available to import.')}
        </p>
      )}
      <label className="flex items-center gap-3 text-sm">
        <Checkbox checked={pin} onCheckedChange={(v) => setPin(v === true)} />
        {t('workBoard.direct.pinImport', 'Pin to the top after import')}
      </label>
    </BoardDialog>
  )
}
