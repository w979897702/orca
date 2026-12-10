import { useState, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { withBoardActionCleanup, FieldSelect } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'

export function WorkItemSimulators({
  space,
  item,
  settings,
  open,
  setOpen,
  openSettings,
  refresh
}: {
  space?: Workspace
  item: Item
  settings: BoardData['settings']
  open: boolean
  setOpen: (open: boolean) => void
  openSettings: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const bound = !!(space?.androidSimulator || space?.iosSimulator)
  const platforms = ['android', 'ios'] as const
  async function save(platform: (typeof platforms)[number], name: string) {
    setSaving(true)
    setError('')
    await withBoardActionCleanup(
      async () => {
        try {
          const patch =
            platform === 'android'
              ? { androidSimulator: name || null }
              : { iosSimulator: name || null }
          await (space
            ? boardRpc('workspace.update', { id: space.id, ...patch })
            : boardRpc('workspace.prepare', {
                id: item.id,
                ifVersion: item.version,
                repositories: [],
                ...patch
              }))
          await refresh()
        } catch (e) {
          setError(String(e))
        }
      },
      async () => {
        setSaving(false)
      }
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={bound ? 'ghost' : 'dashed'} size="pill" className="max-w-full">
          {bound ? (
            platforms.map((p) => {
              const name = space?.[`${p}Simulator`]
              if (!name) {
                return null
              }
              const hue = settings.simulatorColors?.[p]?.[name] ?? (p === 'android' ? 150 : 290)
              const style: CSSProperties & { '--hue': number } = { '--hue': hue }
              return (
                <Badge key={p} variant="simulator" className="max-w-full" style={style}>
                  <span className="truncate">{name}</span>
                </Badge>
              )
            })
          ) : (
            <>＋ {t('workBoard.native.bindSimulator', 'Bind simulator')}</>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <div className="grid gap-3 p-4">
          {!settings.simulators.android.length && !settings.simulators.ios.length && (
            <p className="text-xs text-muted-foreground">
              {t('workBoard.native.noSimulators', 'No simulators configured.')}
            </p>
          )}
          <fieldset disabled={saving || !!space?.archivedAt} className="grid gap-2">
            {platforms.map((p) => {
              const current = space?.[`${p}Simulator`] ?? ''
              const names = new Set([...settings.simulators[p], ...(current ? [current] : [])])
              return (
                <FieldSelect
                  key={p}
                  label={
                    p === 'android'
                      ? t('workBoard.native.androidEmulator', 'Android emulator')
                      : t('workBoard.native.iOSSimulator', 'iOS simulator')
                  }
                  value={current}
                  options={Object.fromEntries([
                    ['', t('workBoard.native.noBinding', 'No binding')],
                    ...Array.from(names, (n) => [n, n])
                  ])}
                  change={(v) => void save(p, v)}
                />
              )
            })}
          </fieldset>
          {(!space || space.archivedAt || item.workspaceBinding === 'legacy-shared') && (
            <p className="text-xs text-muted-foreground">
              {!space
                ? t(
                    'workBoard.native.bindPrepares',
                    'Binding a device prepares a dedicated workspace.'
                  )
                : space.archivedAt
                  ? t(
                      'workBoard.native.archivedSimulators',
                      'Restore the archived workspace to change its bindings.'
                    )
                  : t(
                      'workBoard.native.sharedBindings',
                      'Changes apply to all work items linked to this workspace.'
                    )}
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              setOpen(false)
              openSettings()
            }}
          >
            {t('workBoard.native.configureDevices', 'Configure device list')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
