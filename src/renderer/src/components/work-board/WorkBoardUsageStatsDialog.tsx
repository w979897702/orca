import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  queryFeatureUsageReport,
  formatFeatureUsageMarkdown,
  type FeatureUsageStore,
  type UsageOptions
} from '../../../../shared/work-items/feature-usage'
import { usageCategories, usageSources } from '../../../../shared/work-items/feature-usage-catalog'
import { boardRpc } from './work-board-rpc'
import { BoardDialog, Action, FieldSelect } from './work-board-actions'

export function WorkBoardUsageStatsDialog({ close }: { close: () => void }) {
  const t = useTranslate(),
    locale = useIntlLocale()
  const [store, setStore] = useState<FeatureUsageStore>(),
    [error, setError] = useState('')
  const [range, setRange] = useState<UsageOptions['range']>('30d'),
    [scope, setScope] = useState<'human' | 'desktop' | 'mobile' | 'hotkey'>('human')
  const [includeCli, setCli] = useState(false),
    [category, setCategory] = useState('all'),
    [confirm, setConfirm] = useState(false)
  useEffect(() => {
    let active = true
    void boardRpc('usage.get').then(
      (s) => {
        if (active) {
          setStore(s)
        }
      },
      (e) => {
        if (active) {
          setError(String(e))
        }
      }
    )
    return () => {
      active = false
    }
  }, [])
  const report =
    store &&
    queryFeatureUsageReport(store, {
      range,
      scope,
      includeCli,
      category: category === 'all' ? undefined : category
    })
  const sources = {
    human: t('workBoard.usage.human', 'My actions'),
    desktop: t('workBoard.usage.desktop', 'Desktop'),
    mobile: t('workBoard.usage.mobile', 'Mobile'),
    hotkey: t('workBoard.usage.hotkey', 'Shortcuts')
  }
  return (
    <BoardDialog
      title={t('workBoard.usage.title', 'Usage statistics')}
      width="calendar"
      close={close}
      footer={
        <>
          {confirm ? (
            <>
              <span role="alert" className="mr-auto self-center text-sm">
                {t('workBoard.usage.confirm', 'Clear all usage data?')}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                {t('workBoard.usage.cancel', 'Cancel')}
              </Button>
              <Action
                variant="destructive"
                run={async () => {
                  setStore(await boardRpc('usage.reset'))
                  setConfirm(false)
                }}
              >
                {t('workBoard.usage.reset', 'Reset counts')}
              </Action>
            </>
          ) : (
            <>
              <Button
                className="mr-auto"
                size="sm"
                variant="ghost"
                disabled={!report}
                onClick={() => setConfirm(true)}
              >
                {t('workBoard.usage.reset', 'Reset counts')}
              </Button>
              <Action
                disabled={!report}
                run={async () => {
                  if (report) {
                    await window.api.ui.writeClipboardText(formatFeatureUsageMarkdown(report))
                    toast.success(t('workBoard.usage.copied', 'Copied'))
                  }
                }}
              >
                {t('workBoard.usage.copy', 'Copy Markdown')}
              </Action>
            </>
          )}
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-4">
        <Tabs
          value={range}
          onValueChange={(v) => {
            if (v === '7d' || v === '30d' || v === 'all') {
              setRange(v)
            }
          }}
        >
          <TabsList size="segmented" aria-label={t('workBoard.usage.range', 'Time range')}>
            <TabsTrigger value="7d">{t('workBoard.usage.week', 'Last 7 days')}</TabsTrigger>
            <TabsTrigger value="30d">{t('workBoard.usage.month', 'Last 30 days')}</TabsTrigger>
            <TabsTrigger value="all">{t('workBoard.usage.all', 'All')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <FieldSelect
          label={t('workBoard.usage.source', 'Source')}
          value={scope}
          options={sources}
          change={setScope}
        />
        <FieldSelect
          label={t('workBoard.usage.module', 'Module')}
          value={category}
          options={{
            all: t('workBoard.usage.all', 'All'),
            ...Object.fromEntries(
              Object.entries(usageCategories).map(([id, label]) => [
                id,
                t(`workBoard.usage.categories.${id}`, label)
              ])
            )
          }}
          change={setCategory}
        />
        <label className="flex items-center gap-2 py-2 text-xs">
          <Switch checked={includeCli} onCheckedChange={setCli} />
          {t('workBoard.usage.cli', 'Include Agent CLI')}
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <dl className="grid grid-cols-4 gap-3 rounded-md border bg-muted/30 p-3">
            {[
              [t('workBoard.usage.total', 'Total actions'), report.total],
              [
                t('workBoard.usage.used', 'Features used'),
                `${report.used} / ${report.featureCount}`
              ],
              [t('workBoard.usage.zero', 'Unused features'), report.zero],
              [
                t('workBoard.usage.since', 'Tracking since'),
                new Date(report.startedAt).toLocaleDateString(locale)
              ]
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { title: t('workBoard.usage.top', 'Most used'), rows: report.topUsed, rank: true },
              {
                title: t('workBoard.usage.candidates', 'Unused and infrequent'),
                rows: report.zeroOrLowUsed,
                rank: false
              }
            ].map(({ title, rows, rank }) => (
              <section key={title} className="min-w-0 rounded-md border">
                <h3 className="border-b px-3 py-2 font-semibold">{title}</h3>
                <div className="max-h-[44vh] overflow-y-auto scrollbar-sleek px-3">
                  {rows.length === 0 && (
                    <p className="py-3 text-sm text-muted-foreground">
                      {t('workBoard.usage.empty', 'No entries')}
                    </p>
                  )}
                  {rows.map((f) => (
                    <div key={f.id} className="space-y-1 border-b py-2 last:border-0">
                      <div className="flex justify-between gap-2 text-sm">
                        <span>{t(`workBoard.usage.features.${f.id}`, f.label)}</span>
                        <strong className="tabular-nums">{f.count}</strong>
                      </div>
                      {rank ? (
                        <>
                          <div className="h-1 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${(100 * f.count) / report.total}%` }}
                            />
                          </div>
                          <div className="flex items-center gap-1 text-2xs text-muted-foreground">
                            {usageSources
                              .filter((s) => f.bySource[s])
                              .map((s) => (
                                <Badge key={s} variant="secondary">
                                  {s === 'cli' ? s.toUpperCase() : sources[s]}
                                </Badge>
                              ))}
                            <time className="ml-auto">
                              {new Date(f.lastUsedAt).toLocaleString(locale)}
                            </time>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {f.location.startsWith('orca work ')
                            ? f.locationHint
                            : t(`workBoard.usage.locations.${f.location}`, f.locationHint)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </BoardDialog>
  )
}
