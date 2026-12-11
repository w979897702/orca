import { Pressable, Text, View } from 'react-native'
import { IconButton } from '../ui/components/IconButton'
import { ArrowLeft01Icon, ArrowRight01Icon } from '../ui/icons/icon-set'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import {
  buildReleaseMonthGrid,
  mergeCalendarMonthEvents
} from '../../../src/shared/work-items/release-calendar-grid'
import type {
  ReleaseVersionEntry,
  ReleaseCalendarEvent
} from '../../../src/shared/work-items/release-calendar'
import { workBoardStylesSheet } from './work-board-styles'
import { milestoneLabels } from './mobile-cockpit'
export function MobileWorkBoardMonthGrid({
  month,
  today,
  versions,
  events,
  moveMonth,
  select,
  selectedId
}: {
  month: string
  today: string
  versions: ReleaseVersionEntry[]
  events: ReleaseCalendarEvent[]
  moveMonth: (offset: number) => void
  select: (event: ReleaseCalendarEvent) => void
  selectedId?: string
}) {
  const t = useMobileTranslation(),
    locale = useMobileUiLocale(),
    c = useUiColors(),
    s = useUiStyles(workBoardStylesSheet),
    labels = milestoneLabels(t)
  const weeks = buildReleaseMonthGrid(
    month,
    mergeCalendarMonthEvents(events, versions, labels),
    today
  )
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' })
  return (
    <View style={s.calendarCard}>
      <View style={s.cardTop}>
        <IconButton
          icon={ArrowLeft01Icon}
          label={t('workBoard.calendar.previousMonth', 'Previous month')}
          onPress={() => moveMonth(-1)}
        />
        <Text style={s.cardTitle}>{month}</Text>
        <IconButton
          icon={ArrowRight01Icon}
          label={t('workBoard.calendar.nextMonth', 'Next month')}
          onPress={() => moveMonth(1)}
        />
      </View>
      <View style={s.weekDays}>
        {weeks[0].days.map((day) => (
          <Text key={day.date} style={[s.day, { color: c.mutedForeground }]}>
            {weekday.format(new Date(day.date))}
          </Text>
        ))}
      </View>
      {weeks.map(({ days, segments }) => (
        <View key={days[0].date} style={s.week}>
          <View style={s.weekDays}>
            {days.map((d) => (
              <Text
                key={d.date}
                style={[
                  s.day,
                  {
                    color: d.isToday ? c.brandText : d.inMonth ? c.foreground : c.mutedForeground
                  }
                ]}
              >
                {d.dayNum}
              </Text>
            ))}
          </View>
          <View style={{ height: Math.max(1, ...segments.map((e) => e.lane + 1)) * 24 }}>
            {segments.map(({ event, startCol, endCol, lane }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={event.title}
                key={event.id}
                onPress={() => select(event)}
                style={[
                  s.event,
                  {
                    left: `${((startCol - 1) * 100) / 7}%`,
                    width: `${((endCol - startCol + 1) * 100) / 7}%`,
                    top: lane * 24 + 2,

                    backgroundColor:
                      event.id === selectedId
                        ? c.primary
                        : event.milestone === 'release'
                          ? c.successSubtle
                          : c.warningSubtle
                  }
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    s.summaryLine,
                    {
                      color:
                        event.id === selectedId
                          ? c.primaryForeground
                          : event.milestone === 'release'
                            ? c.successText
                            : c.warningText
                    }
                  ]}
                >
                  {event.milestone && startCol === endCol ? labels[event.milestone] : event.title}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}
