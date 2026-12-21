import { withBoardActionCleanup } from './work-board-actions'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  AppWindow,
  Play,
  Square,
  Sun,
  type LucideIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useTranslate } from '@/i18n/use-translate'
import { boardRpc } from './work-board-rpc'
import type { ConsoleDevice, DeviceInventory } from '../../../../shared/work-items/device-console'

export function useDeviceText() {
  const t = useTranslate()
  return (name: string) => {
    if (name === 'title') {
      return t('workBoard.devices.title', 'Device console')
    }
    if (name === 'online') {
      return t('workBoard.devices.online', 'Running and online')
    }
    return t(`workBoard.devices.${name}`, name)
  }
}

export function leaseSource(
  lease: NonNullable<ConsoleDevice['lease']>,
  text: (name: string) => string
) {
  return {
    'orca-work': 'Orca Work',
    'orca-session': text('orcaSession'),
    botmux: 'Botmux',
    cli: 'CLI',
    'device-manager': 'Device Manager'
  }[lease.source ?? 'orca-work']
}

export function deviceSummary(d: ConsoleDevice, text: (name: string) => string) {
  const source = d.lease && d.lease.source !== 'orca-work' && leaseSource(d.lease, text)
  return [source, d.platform === 'ios' ? 'iOS' : 'Android', d.model, d.version]
    .filter(Boolean)
    .join(' · ')
}

export function useDeviceInventory(active = true, poll = false) {
  const [inventory, setInventory] = useState<DeviceInventory>({ devices: [], warnings: [] })
  const [refreshing, setRefreshing] = useState(false)
  const seq = useRef(0)
  const pending = useRef(false)
  const refresh = useCallback(async () => {
    const request = ++seq.current
    pending.current = true
    setRefreshing(true)
    const next = await boardRpc('devices.list').catch((error) => ({
      devices: [],
      warnings: [String(error)]
    }))
    if (seq.current === request) {
      pending.current = false
      setInventory(next)
      setRefreshing(false)
    }
  }, [])
  useEffect(() => {
    if (active) {
      void refresh()
    }
  }, [active, refresh])
  useEffect(() => {
    if (!poll) {
      return
    }
    return installWindowVisibilityInterval({
      intervalMs: 5000,
      run: () => {
        if (!pending.current) {
          void refresh()
        }
      }
    })
  }, [poll, refresh])
  return { ...inventory, refresh, refreshing }
}

export function deviceTarget(d: ConsoleDevice) {
  return { key: d.key, transport: d.transport }
}
export function DeviceAction({
  label,
  icon: Icon,
  variant = 'outline',
  danger,
  run,
  disabled = false
}: {
  label: string
  icon?: LucideIcon
  variant?: 'outline' | 'default'
  danger?: boolean
  run: () => Promise<unknown>
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const txt = useDeviceText()
  return (
    <Button
      size="xs"
      variant={variant}
      className={danger ? 'group' : undefined}
      disabled={busy || disabled}
      onClick={async () => {
        setBusy(true)
        await withBoardActionCleanup(
          async () => {
            await run()
            toast.success(`${label} · ${txt('done')}`)
          },
          () => setBusy(false)
        ).catch((e) => toast.error(String(e)))
      }}
    >
      {Icon && (
        <Icon
          className={danger ? 'size-3 shrink-0 group-hover:text-destructive' : 'size-3 shrink-0'}
        />
      )}
      <span className={danger ? 'truncate group-hover:text-destructive' : 'truncate'}>{label}</span>
    </Button>
  )
}

export function DeviceControls({
  d,
  refresh,
  hero = false
}: {
  d: ConsoleDevice
  refresh: () => Promise<void>
  hero?: boolean
}) {
  const deviceText = useDeviceText()
  const actions: ('start' | 'stop' | 'unlock' | 'focus')[] =
    d.kind === 'usb' ? ['unlock'] : d.online ? ['focus', 'stop'] : ['start']
  return (
    <>
      {actions.map((action) => (
        <DeviceAction
          key={action}
          icon={
            hero ? { start: Play, stop: Square, unlock: Sun, focus: AppWindow }[action] : undefined
          }
          variant={hero && (action === 'start' || action === 'focus') ? 'default' : 'outline'}
          danger={hero && action === 'stop'}
          disabled={d.missing || (d.kind === 'usb' && !d.online)}
          label={deviceText(action)}
          run={async () => {
            await boardRpc('devices.control', { ...deviceTarget(d), action })
            await refresh()
          }}
        />
      ))}
    </>
  )
}

export function ClipboardActions({ d }: { d: ConsoleDevice }) {
  const deviceText = useDeviceText()
  return (
    <>
      {(['toDevice', 'fromDevice'] as const).map((direction) => (
        <DeviceAction
          key={direction}
          icon={direction === 'toDevice' ? ArrowUpFromLine : ArrowDownToLine}
          disabled={!d.online}
          label={deviceText(direction)}
          run={async () => {
            const text =
              direction === 'toDevice' ? await window.api.ui.readClipboardText() : undefined
            const result = await boardRpc('devices.clipboard', {
              ...deviceTarget(d),
              direction,
              text
            })
            if (direction === 'fromDevice') {
              if (!result) {
                throw new Error(deviceText('empty'))
              }
              await window.api.ui.writeClipboardText(result)
            }
          }}
        />
      ))}
    </>
  )
}

export function ReleaseAction({ d, refresh }: { d: ConsoleDevice; refresh: () => Promise<void> }) {
  const deviceText = useDeviceText()
  const lease = d.lease
  return (
    lease && (
      <DeviceAction
        danger
        label={deviceText('release')}
        run={async () => {
          await boardRpc('devices.release', { ...deviceTarget(d), leaseId: lease.leaseId })
          await refresh()
        }}
      />
    )
  )
}
