import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  releaseCalendarDay,
  type ReleaseCalendarEvent
} from '../../../../shared/work-items/release-calendar'
import {
  buildReleaseMonthGrid,
  shiftMonthKey
} from '../../../../shared/work-items/release-calendar-grid'
import { milestoneLabels } from './work-board-release-calendar'

const stageStyles = {
  qa: 'border-callout-note/40 bg-callout-note/10 text-foreground',
  freeze: 'border-status-warning-border bg-status-warning-background text-status-warning-text',
  release: 'border-status-success-border bg-status-success-background text-foreground',
  other: 'border-border bg-secondary text-secondary-foreground'
}

export function WorkBoardReleaseMonthView({
  events,
  selectedVersion,
  selectVersion
}: {
  events: ReleaseCalendarEvent[]
  selectedVersion?: string
  selectVersion: (version: string) => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const today = releaseCalendarDay()
  const [month, setMonth] = useState(
    () =>
      (
        events.find((e) => e.version === selectedVersion && e.endDate >= today) ??
        events.find((e) => e.version === selectedVersion)
      )?.startDate.slice(0, 7) ?? today.slice(0, 7)
  )
  const [selectedId, setSelectedId] = useState<string>()
  const weeks = useMemo(() => buildReleaseMonthGrid(month, events, today), [month, events, today])
  const selected = events.find((event) => event.id === selectedId)
  const monthLabel = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC'
  }).format(new Date(`${month}-01`))
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
  const labels = {
    ...milestoneLabels(t),
    qa: t('workBoard.calendar.qaLegend', 'QA / acceptance'),
    release: t('workBoard.calendar.releaseLegend', 'Release / launch'),
    other: t('workBoard.calendar.otherStage', 'Other stages')
  }
  const untitled = t('workBoard.calendar.untitledEvent', 'Untitled event')
  function navigate(next: string) {
    if (next !== month) {
      setMonth(next)
      setSelectedId(undefined)
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('workBoard.calendar.previousMonth', 'Previous month')}
            onClick={() => navigate(shiftMonthKey(month, -1))}
          >
            <ChevronLeft />
          </Button>
          <h4 className="text-sm font-semibold tabular-nums" aria-live="polite">
            {monthLabel}
          </h4>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('workBoard.calendar.nextMonth', 'Next month')}
            onClick={() => navigate(shiftMonthKey(month, 1))}
          >
            <ChevronRight />
          </Button>
          <Button variant="outline" size="xs" onClick={() => navigate(today.slice(0, 7))}>
            {t('workBoard.calendar.goToToday', 'Today')}
          </Button>
        </div>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          {(['qa', 'freeze', 'release', 'other'] as const).map((stage) => (
            <li key={stage} className="flex items-center gap-1">
              <span aria-hidden className={cn('size-2.5 rounded-sm border', stageStyles[stage])} />
              {labels[stage]}
            </li>
          ))}
        </ul>
      </div>
      <div className="scrollbar-sleek overflow-x-auto rounded-md border">
        <div className="min-w-lg">
          <div className="grid grid-cols-7 divide-x bg-muted/50 text-center text-2xs font-medium text-muted-foreground">
            {weeks[0].days.map((day) => (
              <div className="py-1" key={day.date}>
                {weekday.format(new Date(day.date))}
              </div>
            ))}
          </div>
          {weeks.map(({ days, segments }) => (
            <div key={days[0].date} className="relative isolate min-h-11 border-t pb-1">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 -z-10 grid grid-cols-7 divide-x"
              >
                {days.map((day) => (
                  <div key={day.date} className={cn(!day.inMonth && 'bg-muted/40')} />
                ))}
              </div>
              <div className="grid grid-cols-7">
                {days.map((day) => (
                  <div key={day.date} className="px-1 py-0.5">
                    <time
                      dateTime={day.date}
                      aria-current={day.isToday ? 'date' : undefined}
                      className={cn(
                        'inline-flex size-5 items-center justify-center rounded-full text-2xs tabular-nums',
                        day.isToday
                          ? 'bg-foreground font-semibold text-background'
                          : day.inMonth
                            ? 'text-foreground'
                            : 'text-muted-foreground'
                      )}
                    >
                      {day.dayNum}
                    </time>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {segments.map(({ event, startCol, endCol, lane, isStart, isEnd }) => (
                  <button
                    key={event.id}
                    type="button"
                    title={event.title || untitled}
                    aria-pressed={
                      event.version ? selectedVersion === event.version : selectedId === event.id
                    }
                    onClick={() => {
                      setSelectedId(event.id)
                      if (event.version) {
                        selectVersion(event.version)
                      }
                    }}
                    style={{ gridColumn: `${startCol} / ${endCol + 1}`, gridRow: lane + 1 }}
                    className={cn(
                      'min-w-0 cursor-pointer truncate border px-1.5 py-0.5 text-left text-xs leading-4 hover:brightness-95 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-ring',
                      stageStyles[event.milestone ?? 'other'],
                      isStart ? 'ml-0.5 rounded-l-md' : 'border-l-0',
                      isEnd ? 'mr-0.5 rounded-r-md' : 'border-r-0'
                    )}
                  >
                    {event.title || untitled}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {weeks.every((week) => !week.segments.length) && (
        <p className="text-xs text-muted-foreground">
          {events.length
            ? t('workBoard.calendar.emptyMonth', 'No events this month.')
            : t('workBoard.calendar.empty', 'Sync a calendar or add a version below.')}
        </p>
      )}
      {selected && (
        <section className="rounded-md border bg-card px-3 py-2 text-card-foreground">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h4 className="break-words text-sm font-medium">{selected.title || untitled}</h4>
            <span className="text-xs tabular-nums text-muted-foreground">
              {selected.startDate}
              {selected.endDate !== selected.startDate && ` – ${selected.endDate}`}
            </span>
          </div>
        </section>
      )}
    </div>
  )
}
