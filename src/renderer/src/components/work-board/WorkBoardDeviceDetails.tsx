import { withBoardActionCleanup } from './work-board-actions'
import { DeviceColors } from './WorkBoardSimulatorSettingsDialog'
import { useEffect, useState, type ReactNode } from 'react'
import {
  Copy,
  RefreshCw,
  Star,
  Cpu,
  Smartphone,
  Usb,
  Pencil,
  RotateCcw,
  Bug,
  Network
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useNow } from '@/lib/window-activity/use-now'
import { useIntlLocale } from '@/i18n/use-translate'
import type { ConsoleDevice, DeviceIdentity } from '../../../../shared/work-items/device-console'
import { trackBoardUsage, boardRpc } from './work-board-rpc'
import {
  ClipboardActions,
  DeviceAction,
  DeviceControls,
  ReleaseAction,
  deviceTarget,
  leaseSource,
  useDeviceText
} from './work-board-device-actions'

function Section({
  name,
  action,
  children
}: {
  name: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section>
      <div className="mb-1 flex h-5 items-center justify-between px-0.5">
        <h3 className="text-xs font-medium text-muted-foreground">{name}</h3>
        {action}
      </div>
      <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">{children}</div>
    </section>
  )
}
function CopyValue({ text, label }: { text?: string; label?: string }) {
  const deviceText = useDeviceText()
  return (
    <Button
      size={label ? 'xs' : 'xs-compact'}
      variant={label ? 'outline' : 'ghost-muted'}
      disabled={!text}
      className="min-w-0 max-w-full justify-start"
      title={text}
      aria-label={`${deviceText('copy')} ${label ?? ''} ${text ?? ''}`}
      onClick={() =>
        text &&
        void window.api.ui.writeClipboardText(text).then(
          () => toast.success(deviceText('copied')),
          (e) => toast.error(String(e))
        )
      }
    >
      {label && <span className="text-muted-foreground">{label}</span>}
      <span className="truncate font-mono">{text || '—'}</span>
      <Copy className="ml-auto size-3 shrink-0 opacity-60" />
    </Button>
  )
}
function LeaseExpiry({ expiresAt }: { expiresAt: string }) {
  const locale = useIntlLocale()
  const text = useDeviceText()
  const now = useNow(15000)
  const minutes = Math.ceil((Date.parse(expiresAt) - now) / 60000)
  const format = new Intl.RelativeTimeFormat(locale, { style: 'short' })
  return (
    <p>
      <span className="text-muted-foreground">{text('expires')} · </span>
      {new Date(expiresAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'medium' })}
      {minutes > 0 && ` · ${format.format(minutes, 'minute')}`}
    </p>
  )
}

export function DeviceDetails({ d, refresh }: { d: ConsoleDevice; refresh: () => Promise<void> }) {
  const deviceText = useDeviceText()
  const locale = useIntlLocale()
  const lease = d.lease
  const holder = lease && (lease.workId || lease.label || lease.owner)
  const date = (value: string) =>
    new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'medium' })
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [alias, setAlias] = useState(d.alias)
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(0)
  useEffect(() => {
    let active = true
    setIdentity(null)
    setFailed(false)
    if (d.online) {
      void boardRpc('devices.identity', { key: d.key, transport: d.transport }).then(
        (result) => {
          if (active) {
            setIdentity(result)
          }
        },
        () => {
          if (active) {
            setFailed(true)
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
        if (patch.alias !== undefined) {
          setEditing(false)
        }
      },
      () => setSaving(false)
    ).catch((e) => toast.error(String(e)))
  }
  const identifier = d.serial ?? d.id
  const caps = identity?.capabilities
  const PlatformIcon = d.kind === 'usb' ? Usb : d.kind === 'avd' ? Cpu : Smartphone
  return (
    <article className="min-h-0 min-w-0 space-y-2.5 scrollbar-sleek overflow-y-auto px-4 py-3">
      <div className="flex items-start gap-2.5 border-b pb-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border bg-muted/60">
          <PlatformIcon className="size-5 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {editing ? (
              <form
                className="flex min-w-0 flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  void configure({ alias })
                }}
              >
                <Input
                  autoFocus
                  density="compact"
                  aria-label={deviceText('alias')}
                  value={alias}
                  maxLength={160}
                  onChange={(e) => setAlias(e.target.value)}
                />
                <Button size="xs" disabled={saving}>
                  {deviceText('save')}
                </Button>
              </form>
            ) : (
              <h2 className="min-w-0 max-w-full truncate text-base font-semibold tracking-tight">
                {d.kind === 'usb' ? (
                  <button
                    className="inline-flex max-w-full items-center gap-1"
                    title={deviceText('alias')}
                    onClick={() => {
                      setAlias(d.alias)
                      setEditing(true)
                    }}
                  >
                    <span className="truncate">{d.alias || d.name}</span>
                    <Pencil className="size-3 shrink-0 text-muted-foreground" />
                  </button>
                ) : (
                  d.alias || d.name
                )}
              </h2>
            )}
            <span
              className={`shrink-0 rounded-full border px-1.5 text-2xs ${d.online ? 'border-status-success-border bg-status-success-background text-status-success' : 'border-transparent bg-muted text-muted-foreground'}`}
            >
              {deviceText(d.online ? 'onlineShort' : 'stoppedShort')}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-2xs text-muted-foreground">
            <span>
              {[
                d.model,
                [d.platform === 'ios' ? 'iOS' : 'Android', d.version].filter(Boolean).join(' ')
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <CopyValue text={identifier} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={deviceText('favorite')}
            aria-pressed={d.favorite}
            disabled={saving}
            onClick={() => void configure({ favorite: !d.favorite })}
          >
            <Star
              className={d.favorite ? 'fill-current text-status-warning' : 'text-muted-foreground'}
            />
          </Button>
          <DeviceControls d={d} refresh={refresh} hero />
        </div>
      </div>
      <Section name={deviceText('ownership')}>
        {lease ? (
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="warning">{leaseSource(lease, deviceText)}</Badge>
              <span className="flex-1 break-all font-medium">
                {holder === lease.owner ? deviceText('leased') : holder}
              </span>
              <ReleaseAction d={d} refresh={refresh} />
            </div>
            <p className="break-all">
              <span className="text-muted-foreground">{deviceText('owner')} · </span>
              {lease.owner}
              {lease.ownerPid != null && ` · ${deviceText('pid')} ${lease.ownerPid}`}
            </p>
            {lease.expiresAt && <LeaseExpiry expiresAt={lease.expiresAt} />}
            <div className="flex flex-wrap gap-x-3 text-2xs text-muted-foreground">
              <span>
                {deviceText('created')} · {date(lease.createdAt)}
              </span>
              {lease.renewedAt && (
                <span>
                  {deviceText('renewed')} · {date(lease.renewedAt)}
                </span>
              )}
            </div>
            <p className="break-all font-mono text-2xs text-muted-foreground">
              {deviceText('leaseId')} · {lease.leaseId}
            </p>
          </div>
        ) : (
          <p className="text-xs">{deviceText('idle')}</p>
        )}
        {d.works.length > 0 && (
          <div className="space-y-1 border-t border-border/60 pt-2 text-xs">
            <p className="text-muted-foreground">{deviceText('preferred')}</p>
            {d.works.map((w) => (
              <p className="break-words" key={w.identifier}>
                {w.identifier} · {w.title}
              </p>
            ))}
          </div>
        )}
      </Section>
      <Section
        name={deviceText('identity')}
        action={
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={!d.online}
            title={deviceText('refresh')}
            aria-label={deviceText('refresh')}
            onClick={() => {
              trackBoardUsage('identity')
              setReading((v) => v + 1)
            }}
          >
            <RefreshCw />
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {(['uid', 'did'] as const).map((key) => (
            <CopyValue key={key} label={key.toUpperCase()} text={identity?.[key] || undefined} />
          ))}
        </div>
        {failed && (
          <p role="status" className="text-xs text-muted-foreground">
            {deviceText(d.kind === 'ios' ? 'identityUnavailable' : 'paradoorUnavailable')}
          </p>
        )}
        {d.kind !== 'ios' && (
          <div className="grid grid-cols-3 gap-1.5">
            {(['resetDid', 'openDebugPanel', 'openNetworkConfig'] as const).map((action) => (
              <DeviceAction
                key={action}
                icon={
                  { resetDid: RotateCcw, openDebugPanel: Bug, openNetworkConfig: Network }[action]
                }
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
        <div className="grid grid-cols-2 gap-2">
          <ClipboardActions d={d} />
        </div>
      </Section>
      <Section name={deviceText('settings')}>
        <div className="grid gap-2">
          {(
            ['registered', 'pool', ...(d.kind === 'avd' ? ['disableVulkan' as const] : [])] as const
          ).map((k) => (
            <label key={k} className="flex items-center justify-between gap-2 text-xs">
              {deviceText(k)}
              <Switch
                size="compact"
                disabled={saving}
                checked={d[k]}
                onCheckedChange={(on) => void configure({ [k]: on })}
              />
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-border/60 pt-1 text-xs">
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
