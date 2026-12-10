import { useState, type CSSProperties } from 'react'
import { Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { withBoardActionCleanup } from './work-board-actions'
import type { BoardData } from './WorkBoardPage'
import { boardRpc } from './work-board-rpc'

type Device = { name: string; hue?: number }
const platforms = ['android', 'ios'] as const
type Platform = (typeof platforms)[number]

function badgeStyle(hue?: number): CSSProperties & { '--hue'?: number } {
  return { '--hue': hue }
}

export function DeviceColors({
  value,
  label,
  allowDefault,
  disabled,
  change
}: {
  value?: number
  label: string
  allowDefault?: boolean
  disabled?: boolean
  change: (hue: number | undefined) => void
}) {
  const t = useTranslate()
  const colors: [number | undefined, string][] = [
    [undefined, t('workBoard.native.colorDefault', 'Default')],
    [250, t('workBoard.native.colorBlue', 'Blue')],
    [300, t('workBoard.native.colorPurple', 'Purple')],
    [150, t('workBoard.native.colorGreen', 'Green')],
    [200, t('workBoard.native.colorCyan', 'Cyan')],
    [65, t('workBoard.native.colorOrange', 'Orange')],
    [350, t('workBoard.native.colorPink', 'Pink')]
  ]
  return (
    <div role="group" aria-label={label} className="flex items-center">
      {colors
        .filter(([hue]) => allowDefault || hue !== undefined)
        .map(([hue, label]) => (
          <Button
            key={label}
            type="button"
            size="icon-xs-round"
            variant="ghost"
            title={label}
            aria-label={label}
            aria-pressed={value === hue}
            disabled={disabled}
            onClick={() => change(hue)}
          >
            <span
              className={`size-3 rounded-full border bg-muted ${value === hue ? 'ring-2 ring-foreground/60 ring-offset-2 ring-offset-background ring-offset-background' : ''}`}
              style={hue === undefined ? undefined : { backgroundColor: `oklch(0.73 0.16 ${hue})` }}
            />
          </Button>
        ))}
    </div>
  )
}

function DeviceGroup({
  title,
  devices,
  change
}: {
  title: string
  devices: Device[]
  change: (devices: Device[]) => void
}) {
  const t = useTranslate()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  return (
    <section className="grid min-w-0 gap-2" aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {devices.length > 0 && (
        <div className="divide-y rounded-lg border">
          {devices.map((device) => (
            <div key={device.name} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <Badge
                  variant={device.hue === undefined ? 'secondary' : 'simulator'}
                  style={badgeStyle(device.hue)}
                  className="max-w-full"
                  title={device.name}
                >
                  <span className="truncate">{device.name}</span>
                </Badge>
              </div>
              <DeviceColors
                label={device.name}
                value={device.hue}
                allowDefault
                change={(hue) =>
                  change(devices.map((row) => (row.name === device.name ? { ...row, hue } : row)))
                }
              />
              <Button
                variant="ghost-muted-destructive"
                size="icon-sm"
                aria-label={t('workBoard.native.removeDevice', 'Remove {{name}}', {
                  name: device.name
                })}
                onClick={() => change(devices.filter((row) => row.name !== device.name))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const name = input.trim()
          if (
            !name ||
            name === 'none' ||
            Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
          ) {
            setError(
              t(
                'workBoard.native.invalidDeviceName',
                'Enter a device name without control characters. The name “none” is reserved.'
              )
            )
          } else if (devices.some((device) => device.name === name)) {
            setError(t('workBoard.native.duplicateDevice', 'This device is already on the list.'))
          } else {
            change([...devices, { name }])
            setInput('')
            setError('')
          }
        }}
      >
        <Input
          value={input}
          maxLength={160}
          aria-label={t('workBoard.native.deviceName', 'Device name')}
          placeholder={t('workBoard.native.deviceName', 'Device name')}
          onChange={(event) => {
            setInput(event.target.value)
            setError('')
          }}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!input.trim()}>
          {t('workBoard.native.addDevice', 'Add')}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

export function WorkBoardDeviceRegistration({
  settings,
  close,
  refresh
}: {
  settings: BoardData['settings']
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const readDevices = (platform: Platform) =>
    settings.simulators[platform].map((name) => {
      const hue = settings.simulatorColors?.[platform]?.[name]
      return { name, hue: typeof hue === 'number' ? hue : undefined }
    })
  const [draft, setDraft] = useState<Record<Platform, Device[]>>(() => ({
    android: readDevices('android'),
    ios: readDevices('ios')
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (saving) {
      return
    }
    setSaving(true)
    setError('')
    await withBoardActionCleanup(
      async () => {
        try {
          const colors = (rows: Device[]) =>
            Object.fromEntries(
              rows.flatMap(({ name, hue }) => (hue === undefined ? [] : [[name, hue]]))
            )
          await boardRpc('settings.updateSimulators', {
            simulators: {
              android: draft.android.map((d) => d.name),
              ios: draft.ios.map((d) => d.name)
            },
            simulatorColors: { android: colors(draft.android), ios: colors(draft.ios) }
          })
          await refresh()
          close()
        } catch (err) {
          setError(String(err))
        }
      },
      async () => {
        setSaving(false)
      }
    )
  }
  return (
    <section className="min-w-0 space-y-3 scrollbar-sleek overflow-y-auto p-4">
      <h2 className="text-sm font-semibold">
        {t('workBoard.native.simulatorSettings', 'Simulator settings')}
      </h2>
      <fieldset disabled={saving} className="grid min-w-0 gap-5">
        {platforms.map((platform) => (
          <DeviceGroup
            key={platform}
            title={
              platform === 'android'
                ? t('workBoard.native.androidDevices', 'Android devices / emulators')
                : t('workBoard.native.iosSimulators', 'iOS simulators')
            }
            devices={draft[platform]}
            change={(rows) => setDraft({ ...draft, [platform]: rows })}
          />
        ))}
      </fieldset>
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          'workBoard.native.removedDeviceHint',
          'Removing a device keeps existing Work bindings. You can unbind it, but cannot select it for a new binding.'
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {' '}
        <Button variant="outline" disabled={saving} onClick={close}>
          {t('workBoard.native.cancelDialog', 'Cancel')}
        </Button>
        <Button disabled={saving} onClick={() => void save()}>
          {t('workBoard.native.save', 'Save')}
        </Button>
      </div>
    </section>
  )
}
