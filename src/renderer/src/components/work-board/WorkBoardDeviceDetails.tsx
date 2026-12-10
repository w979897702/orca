import { withBoardActionCleanup } from './work-board-actions'
import { DeviceColors } from './WorkBoardSimulatorSettingsDialog'
import { useEffect, useState, type ReactNode } from 'react'
import { Copy, RefreshCw, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { useIntlLocale } from '@/i18n/use-translate'
import type { ConsoleDevice, DeviceIdentity } from '../../../../shared/work-items/device-console'
import { boardRpc } from './work-board-rpc'
import {
  ClipboardActions,
  DeviceAction,
  DeviceControls,
  ReleaseAction,
  deviceTarget,
  useDeviceText
} from './work-board-device-actions'

function Section({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h3 className="text-sm font-semibold">{name}</h3>
      {children}
    </section>
  )
}
function CopyButton({ text }: { text: string }) {
  const deviceText = useDeviceText()
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={deviceText('copy')}
      title={deviceText('copy')}
      onClick={() =>
        void window.api.ui.writeClipboardText(text).then(
          () => toast.success(deviceText('copied')),
          (e) => toast.error(String(e))
        )
      }
    >
      <Copy />
    </Button>
  )
}

export function DeviceDetails({ d, refresh }: { d: ConsoleDevice; refresh: () => Promise<void> }) {
  const deviceText = useDeviceText()
  const locale = useIntlLocale()
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  const [error, setError] = useState('')
  const [alias, setAlias] = useState(d.alias)
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(0)
  useEffect(() => {
    let active = true
    setIdentity(null)
    setError('')
    if (d.online) {
      void boardRpc('devices.identity', { key: d.key, transport: d.transport }).then(
        (result) => {
          if (active) {
            setIdentity(result)
          }
        },
        (e) => {
          if (active) {
            setError(String(e))
          }
        }
      )
    }
    return () => {
      active = false
    }
  }, [d.key, d.transport, d.online, reading])
  const target = deviceTarget(d)
  async function configure(patch: {
    alias?: string
    favorite?: boolean
    pool?: boolean
    hue?: number
    registered?: boolean
    disableVulkan?: boolean
  }) {
    setSaving(true)
    await withBoardActionCleanup(
      async () => {
        await boardRpc('devices.configure', { ...target, patch })
        await refresh()
      },
      () => setSaving(false)
    ).catch((e) => toast.error(String(e)))
  }
  const identifier = d.serial ?? d.id
  const caps = identity?.capabilities
  return (
    <article className="min-w-0 space-y-3 scrollbar-sleek overflow-y-auto p-4">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{d.alias || d.name}</h2>
        <Badge variant="secondary">{deviceText(d.online ? 'online' : 'stopped')}</Badge>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={deviceText('favorite')}
          aria-pressed={d.favorite}
          disabled={saving}
          onClick={() => void configure({ favorite: !d.favorite })}
        >
          <Star className={d.favorite ? 'fill-current' : ''} />
        </Button>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="break-all font-mono">{identifier}</span>
        <CopyButton text={identifier} />
      </div>
      {d.kind === 'usb' && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void configure({ alias })
          }}
        >
          <Input
            density="compact"
            aria-label={deviceText('alias')}
            placeholder={deviceText('alias')}
            value={alias}
            maxLength={160}
            onChange={(e) => setAlias(e.target.value)}
          />
          <Button size="xs" disabled={saving || alias === d.alias}>
            {deviceText('save')}
          </Button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        <DeviceControls d={d} refresh={refresh} />
      </div>
      <Section name={deviceText('ownership')}>
        <div className="space-y-1 text-xs">
          {d.works.length ? (
            d.works.map((w) => (
              <p key={w.identifier}>
                {w.identifier} · {w.title}
              </p>
            ))
          ) : (
            <p>{deviceText('unbound')}</p>
          )}
          {d.lease && (
            <div className="space-y-1 break-all text-muted-foreground">
              <p>
                {d.lease.workId} · {d.lease.owner}
              </p>
              <p>
                {d.lease.leaseId} · {new Date(d.lease.createdAt).toLocaleString(locale)}
              </p>
              <ReleaseAction d={d} refresh={refresh} />
            </div>
          )}
        </div>
      </Section>
      <Section name={deviceText('identity')}>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['uid', 'did'] as const).map((k) => (
            <div key={k} className="flex items-center gap-1">
              <strong>{k.toUpperCase()}</strong>
              <span className="font-mono">{identity?.[k] || '—'}</span>
              {identity?.[k] && <CopyButton text={identity[k]} />}
            </div>
          ))}
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!d.online}
            title={deviceText('refresh')}
            aria-label={deviceText('refresh')}
            onClick={() => setReading((v) => v + 1)}
          >
            <RefreshCw />
          </Button>
        </div>
        {error && (
          <p role="status" className="break-words text-xs text-muted-foreground">
            {error}
          </p>
        )}
        {d.kind !== 'ios' && (
          <div className="flex flex-wrap gap-2">
            {(['resetDid', 'openDebugPanel', 'openNetworkConfig'] as const).map((action) => (
              <DeviceAction
                key={action}
                label={deviceText(action)}
                disabled={
                  !d.online ||
                  !(action === 'resetDid'
                    ? caps?.commands.includes('device.reset-did')
                    : caps?.navigation.hostResumed &&
                      caps.navigation.targets.some(
                        (v) => v.name === (action === 'openDebugPanel' ? 'home' : 'network')
                      ))
                }
                run={async () => {
                  await boardRpc('devices.debug', { ...target, action })
                  setReading((v) => v + 1)
                }}
              />
            ))}
          </div>
        )}
      </Section>
      <Section name={deviceText('clipboard')}>
        <div className="flex flex-wrap gap-2">
          <ClipboardActions d={d} />
        </div>
      </Section>
      <Section name={deviceText('settings')}>
        <div className="flex flex-wrap gap-4">
          {(
            ['registered', 'pool', ...(d.kind === 'avd' ? ['disableVulkan' as const] : [])] as const
          ).map((k) => (
            <label key={k} className="flex items-center gap-2 text-xs">
              <Switch
                size="compact"
                disabled={saving}
                checked={d[k]}
                onCheckedChange={(on) => void configure({ [k]: on })}
              />
              {deviceText(k)}
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          {deviceText('color')}
          <DeviceColors
            value={d.hue}
            label={deviceText('color')}
            disabled={saving}
            change={(hue) => void configure({ hue })}
          />
        </div>
      </Section>
    </article>
  )
}
