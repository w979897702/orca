import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Pencil,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { useScheduleSentinel } from './work-board-sentinels'
import { WorkBoardReleaseScheduleTab } from './WorkBoardReleaseScheduleTab'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  normalizeVersionKey,
  releaseMilestones,
  type ReleaseCalendarState,
  type ReleaseDates
} from '../../../../shared/work-items/release-calendar'
import { BoardDialog, FieldSelect, Action, withBoardActionCleanup } from './work-board-actions'
import { boardRpc, type Item } from './work-board-rpc'
import {
  emptyBoardVersion,
  type BoardVersion
} from '../../../../shared/work-items/release-readiness'
import { CountdownBadge, milestoneLabels } from './work-board-release-calendar'
import { mergeCalendarMonthEvents } from '../../../../shared/work-items/release-calendar-grid'
import { WorkBoardReleaseMonthView } from './WorkBoardReleaseMonthView'
import { WorkBoardReleaseReadiness } from './WorkBoardReleaseReadiness'

type CalendarProps = {
  state?: ReleaseCalendarState
  error: string
  versions: BoardVersion<Item>[]
  updated: (state: ReleaseCalendarState) => void
  viewVersion: (version: string | null, workId?: string) => void
}

export function WorkBoardReleaseCalendarDialog({
  close,
  refresh,
  schedule,
  initialTab,
  ...calendar
}: CalendarProps & {
  initialTab: 'timeline' | 'schedule'
  schedule: ReturnType<typeof useScheduleSentinel>
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  return (
    <BoardDialog
      width="calendar"
      title={t('workBoard.calendar.title', 'Release calendar')}
      close={close}
    >
      <Tabs defaultValue={initialTab}>
        <TabsList size="segmented">
          <TabsTrigger value="timeline">
            {t('workBoard.calendar.timeline', 'Release timeline')}
          </TabsTrigger>
          <TabsTrigger value="schedule">
            {t('workBoard.schedule.tab', 'Feishu schedule import')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <ReleaseTimeline {...calendar} />
        </TabsContent>
        <TabsContent value="schedule">
          <WorkBoardReleaseScheduleTab
            schedule={schedule}
            refresh={refresh}
            openWork={(id) => calendar.viewVersion(null, id)}
          />
        </TabsContent>
      </Tabs>
    </BoardDialog>
  )
}

function ReleaseTimeline({ state, error, versions, updated, viewVersion }: CalendarProps) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const labels = milestoneLabels(t)
  const [calendarId, chooseCalendar] = useState<string>()
  const [label, setLabel] = useState('')
  const [dates, setDates] = useState<ReleaseDates>({})
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const [inheritedDates, setInheritedDates] = useState<ReleaseDates>()
  const monthEvents = mergeCalendarMonthEvents(
    state?.events ?? [],
    state?.manualVersions ?? [],
    labels
  )
  const version = normalizeVersionKey(label)
  const manual = state?.manualVersions.find((entry) => entry.version === version)
  function edit(value: string, inherited?: ReleaseDates) {
    setLabel(value)
    setInheritedDates(inherited)
    const entry = state?.manualVersions.find((v) => v.version === normalizeVersionKey(value))
    setDates({
      qaDate: entry?.qaDate,
      freezeDate: entry?.freezeDate,
      releaseDate: entry?.releaseDate
    })
  }
  function editRow(row: BoardVersion<Item>) {
    edit(row.entry?.label ?? row.label, row.entry)
    form.current?.scrollIntoView({ block: 'nearest' })
  }
  async function change(run: () => Promise<ReleaseCalendarState>, reset = false) {
    setBusy(true)
    setActionError('')
    await withBoardActionCleanup(
      async () => {
        try {
          updated(await run())
          if (reset) {
            edit('')
          }
        } catch (cause) {
          setActionError(String(cause))
        }
      },
      () => setBusy(false)
    )
  }
  function renderSummary(row: BoardVersion<Item>) {
    return (
      <article key={row.version} className="py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-mono text-sm font-semibold">{row.entry?.label ?? row.label}</h4>
              <CountdownBadge entry={row.entry} />
              <span className="text-xs text-muted-foreground">
                {t('workBoard.calendar.completed', '{{done}} / {{total}} completed', {
                  done: row.done,
                  total: row.total
                })}
              </span>
              {row.decisions > 0 && (
                <span className="text-xs text-status-warning-text">
                  {t('workBoard.calendar.decisions', 'Awaiting decision: {{count}}', {
                    count: row.decisions
                  })}
                </span>
              )}
            </div>
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {releaseMilestones.map((key) => (
                <div key={key} className="flex gap-1">
                  <dt className="text-muted-foreground">{labels[key]}</dt>
                  <dd className="tabular-nums">{row.entry?.[`${key}Date`] || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="xs"
              variant="outline"
              aria-expanded={expanded === row.version}
              aria-controls={
                expanded === row.version ? `release-readiness-${row.version}` : undefined
              }
              onClick={() => setExpanded(expanded === row.version ? null : row.version)}
            >
              {expanded === row.version ? <ChevronDown /> : <ChevronRight />}
              {t('workBoard.calendar.readiness', 'Readiness')}
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('workBoard.calendar.edit', 'Edit {{version}}', {
                version: row.label
              })}
              disabled={busy}
              onClick={() => editRow(row)}
            >
              <Pencil />
            </Button>
            <Button size="xs" variant="outline" onClick={() => viewVersion(row.version)}>
              {t('workBoard.calendar.view', 'View in cockpit')}
            </Button>
          </div>
        </div>
        {expanded === row.version && (
          <WorkBoardReleaseReadiness row={row} openWork={(id) => viewVersion(row.version, id)} />
        )}
      </article>
    )
  }
  const health = state?.health
  const hint =
    health?.status === 'missing_scope'
      ? t(
          'workBoard.calendar.missingScope',
          'Feishu calendar read permission is missing. Run this command in a terminal, then sync again.'
        )
      : health?.status === 'needs_auth'
        ? t('workBoard.calendar.needsAuth', 'Sign in to Feishu in a terminal, then sync again.')
        : health?.status === 'unavailable'
          ? t(
              'workBoard.calendar.unavailable',
              'Install and configure lark-cli to sync, or enter dates manually.'
            )
          : health?.status === 'error'
            ? (health.message ?? health.hint)
            : undefined
  return (
    <div className="space-y-3">
      <section className="grid gap-2">
        <div className="flex items-center gap-3">
          <Calendar className="size-4 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-medium">
              {state?.calendarName || t('workBoard.calendar.feishu', 'Feishu calendar')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {state?.lastSyncedAt
                ? t('workBoard.calendar.syncedAt', 'Last synced {{time}}', {
                    time: new Date(state.lastSyncedAt).toLocaleString(locale, {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })
                  })
                : t('workBoard.calendar.neverSynced', 'No successful sync yet')}
            </p>
          </div>
          <Button
            disabled={busy || !state}
            size="sm"
            variant="outline"
            onClick={() => void change(() => boardRpc('calendar.sync', { calendarId }))}
          >
            <RefreshCw />
            {t('workBoard.calendar.sync', 'Sync Feishu')}
          </Button>
        </div>
        {!!state?.calendars.length && (
          <FieldSelect
            label={t('workBoard.calendar.feishu', 'Feishu calendar')}
            value={calendarId ?? state.calendarId ?? ''}
            change={chooseCalendar}
            options={Object.fromEntries(state.calendars.map((c) => [c.id, c.name]))}
          />
        )}
        {hint && (
          <div
            role="status"
            className="grid gap-1 rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-text"
          >
            <p>{hint}</p>
            {health?.fixCommand && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="select-text break-all">{health.fixCommand}</code>
                <Action
                  size="xs"
                  variant="ghost"
                  run={async () => {
                    await window.api.ui.writeClipboardText(health.fixCommand!)
                    setCopied(true)
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied
                    ? t('workBoard.calendar.copied', 'Copied')
                    : t('workBoard.calendar.copy', 'Copy command')}
                </Action>
              </div>
            )}
          </div>
        )}
        {(actionError || error) && (
          <p role="alert" className="text-xs text-destructive">
            {actionError || error}
          </p>
        )}
      </section>
      <section className="border-t pt-3">
        <Tabs defaultValue="month">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {t('workBoard.calendar.timeline', 'Release timeline')}
            </h3>
            <TabsList
              size="segmented"
              aria-label={t('workBoard.calendar.timeline', 'Release timeline')}
            >
              <TabsTrigger value="month">{t('workBoard.calendar.monthView', 'Month')}</TabsTrigger>
              <TabsTrigger value="list">{t('workBoard.calendar.listView', 'List')}</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="month">
            <WorkBoardReleaseMonthView
              events={monthEvents}
              renderVersion={(key) => {
                const row =
                  versions.find((v) => v.version === key) ?? emptyBoardVersion<Item>(key, key)
                return renderSummary(row)
              }}
            />
          </TabsContent>
          <TabsContent value="list">
            {!versions.length && (
              <p className="text-xs text-muted-foreground">
                {t('workBoard.calendar.empty', 'Sync a calendar or add a version below.')}
              </p>
            )}
            <div className="divide-y">{versions.map(renderSummary)}</div>
          </TabsContent>
        </Tabs>
      </section>
      <form
        ref={form}
        className="grid gap-2 border-t pt-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (version && !busy) {
            const overrides = Object.fromEntries(Object.entries(dates).filter(([, value]) => value))
            void change(
              () => boardRpc('calendar.saveVersion', { version: label, ...overrides }),
              true
            )
          }
        }}
      >
        <h3 className="text-sm font-semibold">{t('workBoard.calendar.manual', 'Manual dates')}</h3>
        <p className="text-xs text-muted-foreground">
          {t('workBoard.calendar.inherit', 'Leave a date blank to use the Feishu date.')}
        </p>
        <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="grid gap-1 text-xs">
            {t('workBoard.calendar.version', 'Version')}
            <Input
              required
              maxLength={64}
              density="compact"
              placeholder="2.1.5"
              value={label}
              onChange={(e) => {
                const next = e.target.value
                const key = normalizeVersionKey(next)
                if (
                  key !== version &&
                  (manual || inheritedDates || state?.manualVersions.some((v) => v.version === key))
                ) {
                  edit(next)
                } else {
                  setLabel(next)
                }
              }}
            />
          </label>
          {releaseMilestones.map((key) => (
            <label key={key} className="grid min-w-0 gap-1 text-xs">
              {labels[key]}
              <Input
                type="date"
                density="compact"
                value={dates[`${key}Date`] ?? inheritedDates?.[`${key}Date`] ?? ''}
                onChange={(e) => setDates({ ...dates, [`${key}Date`]: e.target.value })}
              />
            </label>
          ))}
        </fieldset>
        <div className="flex justify-end gap-2">
          {manual && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                void change(
                  () => boardRpc('calendar.deleteVersion', { version: manual.version }),
                  true
                )
              }
            >
              <Trash2 />
              {t('workBoard.calendar.remove', 'Remove override')}
            </Button>
          )}
          <Button type="submit" size="sm" disabled={!version || busy || !state}>
            {t('workBoard.native.save', 'Save')}
          </Button>
        </div>
      </form>
    </div>
  )
}
