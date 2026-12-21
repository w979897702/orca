import { trackBoardUsage, withBoardUsage, boardRpc } from './work-board-rpc'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { Cpu, RefreshCw, Search, Settings2, Smartphone, Usb } from 'lucide-react'
import { isMacUserAgent } from '@/app-shell/platform/user-agent-platform'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { DeviceInventory } from '../../../../shared/work-items/device-console'
import type { BoardData } from './use-work-board-data'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { withBoardActionCleanup } from './work-board-actions'
import { DeviceDetails } from './WorkBoardDeviceDetails'
import { WorkBoardDeviceRegistration } from './WorkBoardSimulatorSettingsDialog'
import {
  useDeviceText,
  useDeviceInventory,
  deviceTarget,
  deviceSummary
} from './work-board-device-actions'

export function useWorkBoardDeviceConsole(
  {
    active,
    consoleOpen: visible,
    setConsoleOpen: setVisible
  }: { active: boolean; consoleOpen: boolean; setConsoleOpen: (open: boolean) => void },
  refreshBoard: () => Promise<void>,
  settings?: BoardData['settings']
) {
  const inventory = useDeviceInventory(active, visible)
  const [consoleSettings, setConsoleSettings] = useState<BoardData['settings']>()
  useEffect(() => {
    if (!visible) {
      return
    }
    let live = true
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
  }, [active, visible])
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
  inventory: DeviceInventory & { refreshing: boolean }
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
      event.target.closest('form, button:not([data-device-row]), [role="combobox"]')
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent
        size="flush"
        surface="panel"
        className="flex h-[600px] max-h-[82vh] flex-col overflow-hidden sm:max-w-[780px] [&>[data-slot=dialog-close]]:top-3.5"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          search.current?.focus()
        }}
        onKeyDownCapture={onKeyDown}
      >
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4 pr-12">
          <DialogTitle size="compact">{deviceText('title')}</DialogTitle>
          {isMacUserAgent() && (
            <span className="font-mono opacity-60">
              <ShortcutKeyCombo size="compact" keys={['⌘⇧S']} />
            </span>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            <Button
              size="icon-sm"
              variant="ghost"
              title={deviceText('refresh')}
              aria-label={deviceText('refresh')}
              disabled={inventory.refreshing}
              aria-busy={inventory.refreshing}
              onClick={() => void refresh().catch((error) => toast.error(String(error)))}
            >
              <RefreshCw className={inventory.refreshing ? 'animate-spin' : undefined} />
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  variant={register ? 'secondary' : 'ghost'}
                  disabled={!settings}
                  aria-pressed={register}
                  aria-label={translate(
                    'workBoard.native.configureDevices',
                    'Configure device list'
                  )}
                  onClick={() => setRegister(!register)}
                >
                  <Settings2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {translate('workBoard.native.configureDevices', 'Configure device list')}
              </TooltipContent>
            </Tooltip>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[34%] shrink-0 flex-col gap-2 border-r bg-muted/30 p-3 sm:w-[268px]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                variant="sidebarSearch"
                inset="leadingIcon"
                surface="background"
                focusFeedback="border"
                ref={search}
                density="compact"
                value={query}
                aria-label={deviceText('search')}
                placeholder={deviceText('search')}
                onChange={(e) => {
                  if (!query.trim() && e.target.value.trim()) {
                    trackBoardUsage('searchDevice')
                  }
                  setQuery(e.target.value)
                }}
              />
            </div>
            <Tabs value={platform} onValueChange={withBoardUsage('platform', setPlatform)}>
              <TabsList size="segmented" className="w-full">
                {['all', 'ios', 'android'].map((k) => (
                  <TabsTrigger key={k} value={k}>
                    {k === 'all'
                      ? deviceText(k)
                      : k === 'ios'
                        ? translate('workBoard.native.iosPlatform', 'iOS')
                        : translate('workBoard.native.androidPlatform', 'Android')}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {inventory.warnings.length > 0 && (
              <div
                role="status"
                className="max-h-24 shrink-0 scrollbar-sleek overflow-y-auto rounded-md border border-status-warning-border bg-status-warning-background px-2 py-1.5 text-xs break-words text-status-warning-text"
              >
                {inventory.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            )}
            <div className="min-h-0 flex-1 space-y-1 scrollbar-sleek overflow-y-auto p-0.5">
              {groups.map(({ name: k, rows: group }) => {
                return (
                  group.length > 0 && (
                    <section key={k}>
                      <h3 className="px-2 pt-2.5 pb-1 text-2xs font-medium text-muted-foreground">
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
                            className="group flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent/60 aria-pressed:bg-background aria-pressed:shadow-xs aria-pressed:ring-1 aria-pressed:ring-border/70"
                          >
                            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                            <span className="grid min-w-0 flex-1 gap-1">
                              <strong className="truncate text-sm font-medium">
                                {d.alias || d.name}
                              </strong>
                              <span className="truncate text-xs text-muted-foreground">
                                {deviceSummary(d, deviceText)}
                              </span>
                              <span className="flex flex-wrap gap-1 empty:hidden">
                                {d.lease && (
                                  <Badge variant="warning" className="max-w-full">
                                    <span className="truncate">{deviceText('leased')}</span>
                                  </Badge>
                                )}
                                {d.works.slice(0, 1).map((w) => (
                                  <Badge variant="secondary" key={w.identifier}>
                                    {w.identifier}
                                    {d.works.length > 1 && ` +${d.works.length - 1}`}
                                  </Badge>
                                ))}
                              </span>
                            </span>
                            {isMacUserAgent() && shortcut <= 9 && (
                              <span
                                className={
                                  d.online
                                    ? 'font-mono opacity-70'
                                    : 'font-mono opacity-0 group-hover:opacity-70 group-aria-pressed:opacity-70'
                                }
                              >
                                <ShortcutKeyCombo size="compact" keys={[`⌘${shortcut}`]} />
                              </span>
                            )}
                            <span
                              aria-label={deviceText(d.online ? 'online' : 'stopped')}
                              className={`mt-1.5 shrink-0 rounded-full ${
                                d.online
                                  ? 'size-2 bg-status-success'
                                  : 'size-1.5 bg-muted-foreground/30'
                              }`}
                            />
                          </button>
                        )
                      })}
                    </section>
                  )
                )
              })}
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col bg-background">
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
        </div>
      </DialogContent>
    </Dialog>
  )
}
