import { useState, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { withBoardActionCleanup, FieldSelect } from './work-board-actions'
import { trackBoardUsage, boardRpc, type Item, type Workspace } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'

import {
  ClipboardActions,
  DeviceControls,
  DeviceAction,
  ReleaseAction,
  deviceTarget,
  useDeviceInventory,
  useDeviceText
} from './work-board-device-actions'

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
  const txt = useDeviceText()
  const inventory = useDeviceInventory(open)
  const [edit, setEdit] = useState(false)
  const [selected, setSelected] = useState<'ios' | 'android'>('android')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const bound = !!(space?.androidSimulator || space?.iosSimulator)
  const platforms = ['android', 'ios'] as const
  const platform = space?.[`${selected}Simulator`]
    ? selected
    : platforms.find((p) => space?.[`${p}Simulator`])
  const binding = platform && space?.[`${platform}Simulator`]
  const device = inventory.devices.find(
    (d) => d.platform === platform && (d.binding === binding || d.id === binding)
  )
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
    <Popover
      open={open}
      onOpenChange={(next) => {
        setEdit(false)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant={bound ? 'ghost' : 'dashed'}
          size="xs"
          className="w-full min-w-0 justify-start"
        >
          {bound ? (
            platforms.map((p) => {
              const name = space?.[`${p}Simulator`]
              if (!name) {
                return null
              }
              const hue = settings.simulatorColors?.[p]?.[name] ?? (p === 'android' ? 150 : 290)
              const style: CSSProperties & { '--hue': number } = { '--hue': hue }
              return (
                <Badge
                  key={p}
                  onClick={() => setSelected(p)}
                  variant="simulator"
                  className="max-w-full"
                  style={style}
                >
                  <span className="truncate">{name}</span>
                </Badge>
              )
            })
          ) : (
            <span className="truncate">
              ＋ {t('workBoard.native.bindSimulator', 'Bind simulator')}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent data-work-popup="" tone="menu" align="start" className="w-72">
        <div className="grid gap-3 p-4">
          {!settings.simulators.android.length && !settings.simulators.ios.length && (
            <p className="text-xs text-muted-foreground">
              {t('workBoard.native.noSimulators', 'No simulators configured.')}
            </p>
          )}
          {bound && !edit && (
            <div className="grid gap-2">
              <div className="flex flex-wrap gap-1">
                {platforms
                  .filter((p) => space?.[`${p}Simulator`])
                  .map((p) => (
                    <Button
                      key={p}
                      size="xs"
                      variant={p === platform ? 'secondary' : 'ghost'}
                      onClick={() => setSelected(p)}
                    >
                      {space?.[`${p}Simulator`]}
                    </Button>
                  ))}
              </div>
              {device && (
                <div className="flex flex-wrap gap-2">
                  <DeviceControls d={device} refresh={inventory.refresh} />
                  {(['uid', 'did'] as const).map((k) => (
                    <DeviceAction
                      key={k}
                      disabled={!device.online}
                      label={`${txt('copy')} ${k.toUpperCase()}`}
                      run={async () => {
                        const identity = await boardRpc('devices.identity', deviceTarget(device))
                        if (!identity[k]) {
                          throw new Error(txt('empty'))
                        }
                        await window.api.ui.writeClipboardText(identity[k])
                        trackBoardUsage('identity')
                      }}
                    />
                  ))}
                  <ClipboardActions d={device} />
                  <ReleaseAction d={device} refresh={inventory.refresh} />
                </div>
              )}
              <Button size="xs" variant="ghost" onClick={() => setEdit(true)}>
                {txt('rebind')}
              </Button>
            </div>
          )}
          {(!bound || edit) && (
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
          )}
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
            {txt('title')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
