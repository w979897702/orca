import { RepositoryBaseFields, showBaseWarnings, useRepositoryBases } from './WorkRepositoryBases'
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  isClientRepository,
  normalizeDeliveryScope,
  defaultDeliveryScope,
  scopeRepositoryIds,
  type DeliveryScope
} from '../../../../shared/work-items/delivery-scope'
import { boardRpc, type Item, type Workspace, type Repository } from './work-board-rpc'
import { Action, withBoardActionCleanup } from './work-board-actions'

export function useScopeRepositories(
  repos: Repository[],
  groupName: string | null,
  enabled = true
) {
  const [deliveryScope, setScope] = useState<DeliveryScope>(defaultDeliveryScope)
  const [selected, setSelected] = useState(() => scopeRepositoryIds(defaultDeliveryScope, repos))
  function toggle(id: string) {
    const next = selected.includes(id)
      ? selected.filter((value) => value !== id)
      : [...selected, id]
    bases.change(id)
    setSelected(next)
    if (
      deliveryScope !== 'custom' &&
      next.length > 0 &&
      !repos.some(
        (repo) =>
          next.includes(repo.id) &&
          (isClientRepository(repo.name) || ['platform', 'idl'].includes(repo.name.toLowerCase()))
      )
    ) {
      setScope('custom')
    }
  }

  function changeScope(scope: DeliveryScope) {
    setScope(scope)
    setSelected((ids) => {
      if (scope === 'custom' && deliveryScope !== 'custom') {
        const defaults = scopeRepositoryIds(deliveryScope, repos)
        if (ids.length === defaults.length && ids.every((id) => defaults.includes(id))) {
          return []
        }
      }
      return scopeRepositoryIds(scope, repos, ids)
    })
  }
  const bases = useRepositoryBases(
    enabled ? repos.filter((repo) => selected.includes(repo.id)) : [],
    groupName
  )
  return {
    deliveryScope,
    changeScope,
    repositories: bases.repositories,
    blocked: bases.blocked,
    picker: { repos, selected, toggle, bases }
  }
}

export function ScopeRepositories({
  repos,
  selected,
  toggle,
  bases,
  busy
}: ReturnType<typeof useScopeRepositories>['picker'] & { busy?: boolean }) {
  const t = useTranslate()
  return (
    <fieldset disabled={busy} className="space-y-2">
      <legend className="text-sm">{t('workBoard.native.repositories', 'Repositories')}</legend>
      <div className="flex flex-wrap gap-1.5">
        {repos.map((repo) => (
          <Button
            key={repo.id}
            size="pill"
            variant={selected.includes(repo.id) ? 'secondary' : 'outline'}
            aria-pressed={selected.includes(repo.id)}
            onClick={() => toggle(repo.id)}
          >
            {selected.includes(repo.id) && <Check className="size-3" />}
            {repo.name}
          </Button>
        ))}
        {!repos.length && (
          <span className="text-xs text-muted-foreground">
            {t('workBoard.intake.noRepos', 'No registered repositories')}
          </span>
        )}
      </div>
      <RepositoryBaseFields bases={bases} />
    </fieldset>
  )
}

export function ScopeRepositoryHint({
  item,
  space,
  repos,
  refresh
}: {
  item: Item
  space?: Workspace
  repos: Repository[]
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const scope = normalizeDeliveryScope(item.deliveryScope)
  const hasPlatform = space?.repositories.some((repo) => repo.name.toLowerCase() === 'platform')
  const platform = repos.find((repo) => repo.name.toLowerCase() === 'platform')
  return (
    <>
      {scope === 'client' && hasPlatform && (
        <p className="text-xs text-muted-foreground">
          {t(
            'workBoard.native.platformReadOnly',
            'Client only. Use platform for read-only interface checks.'
          )}
        </p>
      )}
      {space &&
        item.workspaceBinding === 'exclusive' &&
        !space.archivedAt &&
        !hasPlatform &&
        (scope === 'server' || scope === 'fullstack') &&
        platform && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
            {t(
              'workBoard.native.platformMissing',
              'This workspace needs platform for server delivery.'
            )}
            <Action
              size="xs"
              variant="secondary"
              run={() =>
                withBoardActionCleanup(async () => {
                  const added = await boardRpc('workspace.repository.add', {
                    id: space.id,
                    repositoryId: platform.id
                  })
                  showBaseWarnings(t, added)
                }, refresh)
              }
            >
              {t('workBoard.native.addPlatform', 'Add platform repository')}
            </Action>
          </div>
        )}
    </>
  )
}
