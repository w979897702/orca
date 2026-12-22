import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { RepositoryBase } from '../../../../shared/work-items/repository-base'
import { boardRpc, type Repository, type Workspace } from './work-board-rpc'

function baseWarning(t: Translate, base: RepositoryBase) {
  if (base.status === 'blocked' && !base.expected.length) {
    return t('workBoard.bases.noVersion', 'No Work version. Choose a base branch.')
  }
  const offline = base.source === 'local' || base.source === 'unavailable'
  if (base.status === 'blocked') {
    const options = { release: base.expected[0], feature: base.expected[1] }
    return offline
      ? t(
          'workBoard.bases.offlineMissing',
          'Remote unavailable. Could not confirm {{release}} or {{feature}}. Choose a base branch.',
          options
        )
      : t(
          'workBoard.bases.missing',
          'Neither {{release}} nor {{feature}} exists on origin. Choose a base branch.',
          options
        )
  }
  if (base.status === 'fallback') {
    const options = { release: base.expected[0], branch: base.baseBranch }
    return offline
      ? t(
          'workBoard.bases.offlineFallback',
          'Remote unavailable. Could not confirm {{release}}. Using {{branch}} for now.',
          options
        )
      : t(
          'workBoard.bases.fallback',
          '{{release}} is not on origin yet. Using {{branch}} for now.',
          options
        )
  }
  return offline
    ? t('workBoard.bases.local', 'Remote unavailable. Using local origin references.')
    : ''
}

export function showBaseWarnings(t: Translate, workspace: Workspace) {
  for (const base of workspace.baseResolutions ?? []) {
    const warning = baseWarning(t, base)
    if (warning) {
      toast.warning(`${base.name} · ${warning}`)
    }
  }
}

type Preview = { key: string; bases: RepositoryBase[]; error?: string }

export function useRepositoryBases(
  repos: Repository[],
  groupName: string | null,
  workItemId?: string,
  saved?: Workspace['repositoryBases']
) {
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<Preview>()
  const [retry, setRetry] = useState(0)
  const ids = JSON.stringify(repos.map((repo) => repo.id))
  const key = JSON.stringify([ids, groupName, workItemId, saved, retry])
  useEffect(() => {
    if (ids === '[]') {
      return
    }
    let active = true
    const timer = setTimeout(() => {
      void boardRpc('workspace.repository.preview', {
        repositoryIds: JSON.parse(ids),
        groupName,
        workItemId
      }).then(
        (bases) => {
          if (active) {
            setPreview({ key, bases })
          }
        },
        (error: unknown) => {
          if (active) {
            setPreview({ key, bases: [], error: String(error) })
          }
        }
      )
    }, 120)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key, groupName, ids, workItemId])

  const current = preview?.key === key ? preview : undefined
  const change = (id: string, branch?: string) =>
    setOverrides((previous) => {
      const next = { ...previous }
      if (branch === undefined) {
        delete next[id]
      } else {
        next[id] = branch
      }
      return next
    })
  const rows = repos.map((repo) => {
    const base = current?.bases.find((entry) => entry.repositoryId === repo.id)
    return { repo, base, override: overrides[repo.id] }
  })
  return {
    rows,
    change,
    error: current?.error,
    retry: () => setRetry((n) => n + 1),
    reset: () => setOverrides({}),
    blocked: rows.some(({ base, override }) => !(override ?? base?.baseBranch)?.trim()),
    repositories: rows.map(({ repo, override }) => ({
      repositoryId: repo.id,
      baseBranch: override?.trim()
    }))
  }
}

export function RepositoryBaseFields({ bases }: { bases: ReturnType<typeof useRepositoryBases> }) {
  const t = useTranslate()
  if (!bases.rows.length) {
    return null
  }
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">
        {t('workBoard.native.baseBranch', 'Base branch')}
      </p>
      {bases.error && (
        <div role="alert" className="flex items-center gap-2 text-xs text-destructive">
          <span className="min-w-0 break-words">{bases.error}</span>
          <Button size="xs" variant="outline" onClick={bases.retry}>
            {t('workBoard.native.retry', 'Retry')}
          </Button>
        </div>
      )}
      {bases.rows.map(({ repo, base, override }) => {
        const change = (branch?: string) => bases.change(repo.id, branch)
        const value = override ?? base?.baseBranch ?? ''
        const manual = override !== undefined
        const warning =
          base && (!manual || (!value.trim() && base.status === 'blocked'))
            ? baseWarning(t, base)
            : ''
        const choices = new Set([...(base?.candidates ?? []), repo.defaultBranch, 'main'])
        const label = t('workBoard.native.baseBranchForValue0', 'Base branch for {{value0}}', {
          value0: repo.name
        })
        return (
          <div
            key={repo.id}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-x-3 gap-y-1"
          >
            <span className="truncate text-sm" title={repo.name}>
              {repo.name}
            </span>
            <div className="flex min-w-0 items-center gap-1">
              <Input
                aria-label={label}
                variant="code"
                density="compact"
                className="min-w-0 flex-1"
                placeholder={
                  !base && !bases.error
                    ? t('workBoard.bases.loading', 'Checking branches…')
                    : t('workBoard.bases.choose', 'Choose or enter a branch')
                }
                value={value}
                onChange={(event) => change(event.target.value)}
              />
              {manual && (
                <Button type="button" variant="ghost" size="xs" onClick={() => change()}>
                  {t('workBoard.bases.reset', 'Use default')}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label={t('workBoard.bases.options', 'Branch options for {{name}}', {
                      name: repo.name
                    })}
                  >
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" data-work-popup="" className="max-w-sm">
                  {[...choices].map((branch) => (
                    <DropdownMenuItem key={branch} onSelect={() => change(branch)}>
                      <span className="break-all font-mono text-xs">{branch}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {warning && (
              <div
                role="status"
                className="col-span-2 flex items-center justify-between gap-2 rounded-md bg-status-warning-background px-2 py-1 text-xs text-status-warning-foreground"
              >
                <span className="min-w-0 break-words">{warning}</span>
                {base?.status === 'blocked' && (
                  <Button type="button" variant="outline" size="xs" onClick={() => change('main')}>
                    {t('workBoard.bases.useMain', 'Use main')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
