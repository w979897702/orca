import { withBoardActionCleanup } from './work-board-actions'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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

export function useDeviceInventory(active = true) {
  const [inventory, setInventory] = useState<DeviceInventory>({ devices: [], warnings: [] })
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++seq.current
    try {
      const next = await boardRpc('devices.list')
      if (seq.current === request) {
        setInventory(next)
      }
    } catch (err) {
      if (seq.current === request) {
        setInventory({ devices: [], warnings: [String(err)] })
      }
    }
  }, [])
  useEffect(() => {
    if (active) {
      void refresh()
    }
  }, [active, refresh])
  return { ...inventory, refresh }
}

export function deviceTarget(d: ConsoleDevice) {
  return { key: d.key, transport: d.transport }
}
export function DeviceAction({
  label,
  run,
  disabled = false
}: {
  label: string
  run: () => Promise<unknown>
  disabled?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const txt = useDeviceText()
  return (
    <Button
      size="xs"
      variant="outline"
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
      {label}
    </Button>
  )
}

export function DeviceControls({ d, refresh }: { d: ConsoleDevice; refresh: () => Promise<void> }) {
  const deviceText = useDeviceText()
  const actions: ('start' | 'stop' | 'unlock' | 'focus')[] =
    d.kind === 'usb' ? ['unlock'] : d.online ? ['stop', 'focus'] : ['start']
  return (
    <>
      {actions.map((action) => (
        <DeviceAction
          key={action}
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
        label={deviceText('release')}
        run={async () => {
          await boardRpc('devices.release', { ...deviceTarget(d), leaseId: lease.leaseId })
          await refresh()
        }}
      />
    )
  )
}
