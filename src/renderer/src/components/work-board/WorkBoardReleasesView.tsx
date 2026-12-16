import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import type { ReviewWindow } from '../../../../shared/work-items/data-review'
import type { DailyBrief } from '../../../../shared/work-items/daily-brief'
import { trackBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { useState } from 'react'
import { RefreshCw, Check, Copy, Pencil } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import {
  releaseCalendarDay,
  type ReleaseCalendarState
} from '../../../../shared/work-items/release-calendar'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'
import { scheduleDiffCount } from '../../../../shared/work-items/release-schedule'
import { mergeCalendarMonthEvents } from '../../../../shared/work-items/release-calendar-grid'
import { FieldSelect, Action } from './work-board-actions'
import type { useScheduleSentinel } from './work-board-sentinels'
import { CountdownBadge, milestoneLabels } from './work-board-release-calendar'
import { WorkBoardReleaseMonthView } from './WorkBoardReleaseMonthView'
import { WorkBoardReleaseReadiness } from './WorkBoardReleaseReadiness'
import { WorkBoardReleaseDates } from './WorkBoardReleaseDates'
import { WorkBoardReleaseScheduleTab } from './WorkBoardReleaseScheduleTab'

type ReleaseTab = 'timeline' | 'schedule'
type Props = {
  close: () => void
  state?: ReleaseCalendarState
  error: string
  updated: (next: ReleaseCalendarState) => void
  versions: BoardVersion<Item>[]
  selectedVersion?: string
  selectVersion: (key: string) => void
  tab: ReleaseTab
  setTab: (tab: ReleaseTab) => void
  schedule: ReturnType<typeof useScheduleSentinel>
  refresh: () => Promise<void>
  prs: WorkPrStatuses
  brief: DailyBrief
  ackDataReview: (version: string, window: ReviewWindow) => Promise<void>
  runDataReview: (version: string, window?: ReviewWindow) => Promise<void>
  runFactAudit: (version: string) => Promise<void>
  runPreReviewRegression: (version: string) => Promise<void>
  openPr: (version: string, item: Item, url: string, external: boolean) => void
  viewVersion: (version: string | null, workId?: string) => void
}
export function WorkBoardReleasesView({
  close,
  state,
  error,
  updated,
  versions,
  selectedVersion,
  selectVersion,
  tab,
  setTab,
  schedule,
  refresh,
  prs,
  brief: { dataReviews, dataReviewAcks },
  ackDataReview,
  runDataReview,
  runFactAudit,
  runPreReviewRegression,
  openPr,
  viewVersion
}: Props) {
  const t = useTranslate(),
    locale = useIntlLocale()
  const [query, setQuery] = useState('')
  const [calendarId, chooseCalendar] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const today = releaseCalendarDay()
  const events = mergeCalendarMonthEvents(
    state?.events ?? [],
    state?.manualVersions ?? [],
    milestoneLabels(t)
  )
  const needle = query.trim().toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(needle)
  const eventVersions = new Set(events.filter((e) => matches(e.title)).map((e) => e.version))
  const rows = versions.filter(
    (v) =>
      eventVersions.has(v.version) ||
      matches(v.label) ||
      matches(v.version) ||
      v.items.some((item) => matches(item.title) || matches(item.identifier))
  )
  const filteredEvents = events.filter(
    (e) => matches(e.title) || (e.version && rows.some((r) => r.version === e.version))
  )
  const active = rows.filter((v) => v.activeWork)
  const upcoming = active
    .flatMap((row) =>
      [row.entry?.qaDate, row.entry?.freezeDate]
        .filter((date): date is string => !!date && date >= today)
        .map((date) => ({ row, date }))
    )
    .sort((a, b) => a.date.localeCompare(b.date))
  const row =
    rows.find((v) => v.version === selectedVersion) ?? upcoming[0]?.row ?? active[0] ?? rows[0]
  const unread = scheduleDiffCount(schedule.state?.unreadDiff)
  function chooseVersion(key: string) {
    selectVersion(key)
    setEditing(false)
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
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center justify-between border-b px-3 text-sm font-medium">
        {t('workBoard.toolbar.releases', 'Releases')}
        <Button variant="ghost" size="sm" onClick={close}>
          {t('workFirst.back', 'Return to Task Center')}
        </Button>
      </header>
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v === 'schedule' ? 'schedule' : 'timeline')}
        className="flex min-h-0 flex-1 flex-col"
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
          <TabsList size="segmented">
            <TabsTrigger value="timeline">
              {t('workBoard.calendar.overview', 'Release overview')}
            </TabsTrigger>
            <TabsTrigger value="schedule">
              {t('workBoard.schedule.tab', 'Feishu schedule import')}
              {unread > 0 && <Badge variant="warning">{unread}</Badge>}
            </TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-2 text-xs">
            <Input
              density="compact"
              className="w-36"
              aria-label={t('workBoard.native.search', 'Search')}
              placeholder={t('workBoard.native.search', 'Search')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {state?.calendars.length ? (
              <FieldSelect
                label={t('workBoard.calendar.feishu', 'Feishu calendar')}
                value={calendarId ?? state.calendarId ?? ''}
                change={chooseCalendar}
                options={Object.fromEntries(state.calendars.map((c) => [c.id, c.name]))}
              />
            ) : (
              <span>{state?.calendarName}</span>
            )}
            {state?.lastSyncedAt && (
              <span className="text-xs text-muted-foreground">
                {t('workBoard.calendar.syncedAt', 'Last synced {{time}}', {
                  time: new Date(state.lastSyncedAt).toLocaleString(locale, {
                    dateStyle: 'short',
                    timeStyle: 'short'
                  })
                })}
              </span>
            )}
            <Action
              size="xs"
              disabled={!state}
              run={async () => {
                updated(await boardRpc('calendar.sync', { calendarId }))
                trackBoardUsage('sync')
              }}
            >
              <RefreshCw />
              {t('workBoard.calendar.sync', 'Sync Feishu')}
            </Action>
          </div>
        </header>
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
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        <TabsContent value="timeline" className="min-h-0 flex-1 overflow-hidden">
          <div className="scrollbar-sleek h-full overflow-auto">
            <div className="grid h-full min-h-0 grid-cols-[minmax(32rem,56fr)_minmax(22rem,44fr)]">
              <div className="scrollbar-sleek min-w-0 overflow-y-auto border-r p-4">
                <Tabs defaultValue="month" onValueChange={() => trackBoardUsage('view')}>
                  <TabsList size="segmented">
                    <TabsTrigger value="month">
                      {t('workBoard.calendar.monthView', 'Month')}
                    </TabsTrigger>
                    <TabsTrigger value="list">
                      {t('workBoard.calendar.listView', 'List')}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="month">
                    <WorkBoardReleaseMonthView
                      events={filteredEvents}
                      selectedVersion={row?.version}
                      selectVersion={chooseVersion}
                    />
                  </TabsContent>
                  <TabsContent value="list">
                    <div className="divide-y">
                      {rows.map((r) => (
                        <Button
                          key={r.version}
                          size="sm"
                          variant={row?.version === r.version ? 'secondary' : 'ghost'}
                          aria-pressed={row?.version === r.version}
                          data-current={row?.version === r.version}
                          className="flex w-full justify-start"
                          onClick={() => chooseVersion(r.version)}
                        >
                          {r.entry?.label ?? r.label}
                          <CountdownBadge entry={r.entry} />
                          <span className="ml-auto text-xs text-muted-foreground">
                            {t('workBoard.calendar.completed', '{{done}} / {{total}} completed', {
                              done: r.done,
                              total: r.total
                            })}
                          </span>
                        </Button>
                      ))}
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
              <div className="scrollbar-sleek min-w-0 overflow-auto p-4">
                {row ? (
                  <WorkBoardReleaseReadiness
                    key={row.version}
                    openPr={(item, url, external) => openPr(row.version, item, url, external)}
                    row={row}
                    {...{
                      runFactAudit,
                      runPreReviewRegression,
                      runDataReview,
                      ackDataReview,
                      prs,
                      dataReviewAcks,
                      dataReviews
                    }}
                    openWork={(id) => viewVersion(row.version, id)}
                    viewVersion={() => viewVersion(row.version)}
                    editing={editing}
                    toggleEdit={() => setEditing(!editing)}
                    editor={
                      editing && (
                        <WorkBoardReleaseDates
                          key={row.version}
                          state={state}
                          updated={updated}
                          label={row.entry?.label ?? row.label}
                          close={() => setEditing(false)}
                        />
                      )
                    }
                  />
                ) : (
                  <>
                    <p className="mb-2 text-xs text-muted-foreground">
                      {needle
                        ? t('components.native-chat.find.noResults', 'No results')
                        : t('workBoard.calendar.empty', 'Sync a calendar or add a version below.')}
                    </p>
                    {!needle && (
                      <>
                        <Button size="xs" variant="outline" onClick={() => setEditing(!editing)}>
                          <Pencil />
                          {t('workBoard.calendar.editDates', 'Edit dates')}
                        </Button>
                        {editing && (
                          <WorkBoardReleaseDates
                            state={state}
                            updated={updated}
                            label=""
                            close={() => setEditing(false)}
                          />
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="schedule" className="min-h-0 flex-1">
          <div className="scrollbar-sleek h-full overflow-auto p-4">
            <WorkBoardReleaseScheduleTab
              schedule={schedule}
              refresh={refresh}
              query={query}
              openWork={(id) => viewVersion(null, id)}
            />
          </div>
        </TabsContent>
      </Tabs>
    </section>
  )
}
