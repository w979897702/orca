import { useState } from 'react'
import { Cpu, RefreshCw, Smartphone, Usb } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { DeviceInventory } from '../../../../shared/work-items/device-console'
import type { BoardData } from './use-work-board-data'
import { BoardDialog } from './work-board-actions'
import { DeviceDetails } from './WorkBoardDeviceDetails'
import { WorkBoardDeviceRegistration } from './WorkBoardSimulatorSettingsDialog'
import { useDeviceText, useDeviceInventory } from './work-board-device-actions'

export function useWorkBoardDeviceConsole(
  active: boolean,
  refreshBoard: () => Promise<void>,
  settings?: BoardData['settings']
) {
  const inventory = useDeviceInventory(active)
  const [visible, setVisible] = useState(false)
  return {
    onlineCount: inventory.devices.filter((d) => d.online).length,
    open: () => {
      setVisible(true)
      void inventory.refresh()
    },
    dialog: visible && settings && (
      <WorkBoardDeviceConsoleDialog
        inventory={inventory}
        settings={settings}
        close={() => setVisible(false)}
        refresh={async () => {
          await Promise.all([inventory.refresh(), refreshBoard()])
        }}
      />
    )
  }
}
export function WorkBoardDeviceConsoleDialog({
  settings,
  inventory,
  refresh,
  close
}: {
  settings: BoardData['settings']
  inventory: DeviceInventory
  refresh: () => Promise<void>
  close: () => void
}) {
  const deviceText = useDeviceText()
  const [register, setRegister] = useState(false)
  const translate = useTranslate()
  const [query, setQuery] = useState('')
  const [platform, setPlatform] = useState('all')
  const [key, setKey] = useState('')
  const devices = inventory.devices.filter(
    (d) =>
      (platform === 'all' || d.platform === platform) &&
      [d.alias, d.name, d.id, d.model, d.binding]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase())
  )
  const selected =
    devices.find((d) => d.key === key) ?? devices.find((d) => d.favorite) ?? devices[0]
  return (
    <BoardDialog width="calendar" title={deviceText('title')} flush close={close}>
      <div className="grid h-[75vh] min-h-0 grid-cols-[minmax(12rem,1fr)_minmax(0,1.8fr)]">
        <aside className="flex min-h-0 flex-col gap-3 border-r p-3">
          <div className="flex gap-1">
            <Input
              density="compact"
              value={query}
              aria-label={deviceText('search')}
              placeholder={deviceText('search')}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button
              size="icon-sm"
              variant="ghost"
              title={deviceText('refresh')}
              aria-label={deviceText('refresh')}
              onClick={() => void refresh()}
            >
              <RefreshCw />
            </Button>
          </div>
          <div className="flex gap-1">
            {['all', 'ios', 'android'].map((k) => (
              <Button
                key={k}
                variant={platform === k ? 'secondary' : 'ghost'}
                size="xs"
                aria-pressed={platform === k}
                onClick={() => setPlatform(k)}
              >
                {k === 'all'
                  ? deviceText(k)
                  : k === 'ios'
                    ? translate('workBoard.native.iosPlatform', 'iOS')
                    : translate('workBoard.native.androidPlatform', 'Android')}
              </Button>
            ))}
          </div>
          <div className="min-h-0 space-y-4 scrollbar-sleek overflow-y-auto">
            {['favorite', 'online', 'stopped'].map((k) => {
              const group = devices.filter(
                (d) => (d.favorite ? 'favorite' : d.online ? 'online' : 'stopped') === k
              )
              return (
                group.length > 0 && (
                  <section key={k}>
                    <h3 className="mb-1 px-2 text-xs font-medium text-muted-foreground">
                      {deviceText(k)} · {group.length}
                    </h3>
                    {group.map((d) => {
                      const Icon = d.kind === 'usb' ? Usb : d.kind === 'avd' ? Cpu : Smartphone
                      return (
                        <button
                          key={d.key}
                          aria-pressed={selected?.key === d.key}
                          onClick={() => {
                            setRegister(false)
                            setKey(d.key)
                          }}
                          className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left hover:bg-accent aria-pressed:bg-accent"
                        >
                          <Icon className="mt-0.5 size-4 shrink-0" />
                          <span className="grid min-w-0 flex-1 gap-1">
                            <strong className="truncate text-sm">{d.alias || d.name}</strong>
                            <span className="truncate text-xs text-muted-foreground">
                              {[d.platform === 'ios' ? 'iOS' : 'Android', d.model, d.version]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            <span className="flex flex-wrap gap-1">
                              {d.works.map((w) => (
                                <Badge variant="secondary" key={w.identifier}>
                                  {w.identifier}
                                </Badge>
                              ))}
                              {d.lease && <Badge variant="warning">{deviceText('leased')}</Badge>}
                            </span>
                          </span>
                          <span
                            aria-label={deviceText(d.online ? 'online' : 'stopped')}
                            className={`mt-2 size-2 shrink-0 rounded-full ${
                              d.online ? 'bg-primary' : 'bg-muted-foreground/40'
                            }`}
                          />
                        </button>
                      )
                    })}
                  </section>
                )
              )
            })}
            {inventory.warnings.map((w) => (
              <p className="break-words text-xs text-muted-foreground" key={w}>
                {w}
              </p>
            ))}
          </div>
          <Button className="mt-auto" size="xs" variant="ghost" onClick={() => setRegister(true)}>
            {translate('workBoard.native.configureDevices', 'Configure device list')}
          </Button>
        </aside>
        {register ? (
          <WorkBoardDeviceRegistration
            settings={settings}
            close={() => setRegister(false)}
            refresh={refresh}
          />
        ) : selected ? (
          <DeviceDetails key={selected.key} d={selected} refresh={refresh} />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">{deviceText('none')}</p>
        )}
      </div>
    </BoardDialog>
  )
}
