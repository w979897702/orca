import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { boardRpc } from './work-board-rpc'
import { Cpu, RefreshCw, Smartphone, Usb } from 'lucide-react'
import { isMacUserAgent } from '@/app-shell/platform/user-agent-platform'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { DeviceInventory } from '../../../../shared/work-items/device-console'
import type { BoardData } from './use-work-board-data'
import { BoardDialog, withBoardActionCleanup } from './work-board-actions'
import { DeviceDetails } from './WorkBoardDeviceDetails'
import { WorkBoardDeviceRegistration } from './WorkBoardSimulatorSettingsDialog'
import { useDeviceText, useDeviceInventory, deviceTarget } from './work-board-device-actions'

export function useWorkBoardDeviceConsole(
  {
    active,
    consoleOpen: visible,
    setConsoleOpen: setVisible
  }: { active: boolean; consoleOpen: boolean; setConsoleOpen: (open: boolean) => void },
  refreshBoard: () => Promise<void>,
  settings?: BoardData['settings']
) {
  const inventory = useDeviceInventory(active)
  const [consoleSettings, setConsoleSettings] = useState<BoardData['settings']>()
  const refreshInventory = inventory.refresh
  useEffect(() => {
    if (!visible) {
      return
    }
    let live = true
    void refreshInventory()
    if (active) {
      return
    }
    void boardRpc('settings').then(
      (value) => {
        if (live) {
          setConsoleSettings(value)
        }
      },
      (error) => {
        if (live) {
          toast.error(String(error))
        }
      }
    )
    return () => {
      live = false
    }
  }, [active, visible, refreshInventory])
  return {
    onlineCount: inventory.devices.filter((d) => d.online).length,
    open: () => setVisible(true),
    dialog: visible && (
      <WorkBoardDeviceConsoleDialog
        inventory={inventory}
        settings={active ? settings : consoleSettings}
        close={() => setVisible(false)}
        refresh={async () => {
          await Promise.all([
            inventory.refresh(),
            active ? refreshBoard() : boardRpc('settings').then(setConsoleSettings)
          ])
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
  settings?: BoardData['settings']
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
  const matches = inventory.devices.filter(
    (d) =>
      (platform === 'all' || d.platform === platform) &&
      [d.alias, d.name, d.id, d.model, d.binding]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase())
  )
  const groupName = (d: DeviceInventory['devices'][number]) =>
    d.favorite ? 'favorite' : d.online ? 'online' : 'stopped'
  const groups = ['favorite', 'online', 'stopped'].map((name) => ({
    name,
    rows: matches.filter((d) => groupName(d) === name)
  }))
  const devices = groups.flatMap((group) => group.rows)
  const selected = devices.find((d) => d.key === key) ?? devices[0]
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const busy = useRef(false)
  const mounted = useRef(false)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    mounted.current = true
    window.api.ui.setDeviceConsoleOpen(true)
    return () => {
      mounted.current = false
      window.api.ui.setDeviceConsoleOpen(false)
    }
  }, [])
  function selectDevice(target: typeof selected) {
    if (!target) {
      return
    }
    setRegister(false)
    setKey(target.key)
    rows.current.get(target.key)?.scrollIntoView({ block: 'nearest' })
  }
  async function activate(target: typeof selected, numbered: boolean) {
    if (!target || busy.current) {
      return
    }
    busy.current = true
    await withBoardActionCleanup(
      async () => {
        await boardRpc('devices.control', {
          ...deviceTarget(target),
          action: target.online ? 'focus' : 'start'
        })
        if (!mounted.current) {
          return
        }
        if (target.online || numbered) {
          close()
        } else {
          await refresh()
        }
      },
      () => {
        busy.current = false
      }
    ).catch((error) => toast.error(String(error)))
  }
  function onKeyDown(event: KeyboardEvent) {
    if (
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.defaultPrevented
    ) {
      return
    }
    const digit = event.metaKey && !event.ctrlKey && !event.altKey && /^[1-9]$/.test(event.key)
    if (!digit && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) {
      return
    }
    if (!digit && !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) {
      return
    }
    if (
      event.key === 'Enter' &&
      event.target instanceof Element &&
      event.target.closest('button:not([data-device-row]), [role="combobox"]')
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      return close()
    }
    if (digit || event.key === 'Enter') {
      if (!event.repeat) {
        const target = digit ? devices[Number(event.key) - 1] : selected
        selectDevice(target)
        void activate(target, digit)
      }
    } else if (selected) {
      const delta = event.key === 'ArrowDown' ? 1 : -1
      selectDevice(devices[(devices.indexOf(selected) + devices.length + delta) % devices.length])
    }
  }
  return (
    <BoardDialog
      width="calendar"
      title={deviceText('title')}
      flush
      close={close}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        search.current?.focus()
      }}
      onKeyDownCapture={onKeyDown}
    >
      <div className="grid h-[75vh] min-h-0 grid-cols-[minmax(12rem,1fr)_minmax(0,1.8fr)]">
        <aside className="flex min-h-0 flex-col gap-3 border-r p-3">
          <div className="flex gap-1">
            <Input
              ref={search}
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
            {groups.map(({ name: k, rows: group }) => {
              return (
                group.length > 0 && (
                  <section key={k}>
                    <h3 className="mb-1 px-2 text-xs font-medium text-muted-foreground">
                      {deviceText(k)} · {group.length}
                    </h3>
                    {group.map((d) => {
                      const shortcut = devices.indexOf(d) + 1
                      const Icon = d.kind === 'usb' ? Usb : d.kind === 'avd' ? Cpu : Smartphone
                      return (
                        <button
                          key={d.key}
                          data-device-row=""
                          ref={(node) => {
                            if (node) {
                              rows.current.set(d.key, node)
                            } else {
                              rows.current.delete(d.key)
                            }
                          }}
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
                          {isMacUserAgent() && shortcut <= 9 && (
                            <ShortcutKeyCombo size="compact" keys={['⌘', String(shortcut)]} />
                          )}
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
          <Button
            disabled={!settings}
            className="mt-auto"
            size="xs"
            variant="ghost"
            onClick={() => setRegister(true)}
          >
            {translate('workBoard.native.configureDevices', 'Configure device list')}
          </Button>
        </aside>
        {register && settings ? (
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
