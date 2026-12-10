import {
  daysSinceRelease,
  type pendingDataReviews
} from '../../../src/shared/work-items/data-review'
import { useState, useRef, useEffect } from 'react'
import { Pressable, Text, View } from 'react-native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { FilterChip } from '../components/nav-bar/FilterChip'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'
import {
  buildReleaseMonthGrid,
  mergeCalendarMonthEvents,
  shiftMonthKey
} from '../../../src/shared/work-items/release-calendar-grid'
import {
  releaseCountdown,
  type ReleaseCalendarEvent,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { milestoneLabels, versionLabel } from './mobile-cockpit'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'
import type { VersionReviewActions } from './version-review-actions'
export function MobileWorkBoardAgenda({
  dataReviews,
  reviewActions,
  mode,
  close,
  today,
  versions,
  events,
  decisions,
  alerts,
  changes,
  count,
  open,
  filter
}: {
  reviewActions?: VersionReviewActions
  dataReviews: ReturnType<typeof pendingDataReviews>
  mode: 'brief' | 'calendar'
  close: () => void
  today: string
  versions: ReleaseVersionEntry[]
  events: ReleaseCalendarEvent[]
  decisions: MobileWorkBoardItem[]
  alerts: MobileWorkBoardItem[]
  changes: NonNullable<MobileWorkBoardProps['scheduleChanges']>
  count: number
  open: (id: string) => void
  filter: (version: string) => void
}) {
  const { onRunFactAudit, onRunPreReviewRegression, onRunDataReview, onAckDataReview } =
    reviewActions ?? {}
  const locale = useMobileUiLocale()
  const t = useMobileTranslation(),
    c = useMobileColors(),
    s = useThemedStyles(workBoardStylesSheet)
  const [month, setMonth] = useState(today.slice(0, 7)),
    [list, setList] = useState(false),
    [selection, select] = useState<ReleaseCalendarEvent | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  function actionButton(
    label: string,
    action?: (current: () => boolean) => Promise<void>,
    active = false
  ) {
    return (
      <FilterChip
        active={active}
        label={label}
        disabled={!action || busy}
        onPress={async () => {
          if (!action || request.current) {
            return
          }
          const token = Symbol()
          request.current = token
          const current = () => request.current === token
          setBusy(true)
          setError('')
          try {
            await action(current)
          } catch (cause) {
            if (current()) {
              setError(cause instanceof Error ? cause.message : String(cause))
            }
          } finally {
            if (current()) {
              request.current = null
              setBusy(false)
            }
          }
        }}
      />
    )
  }
  function versionActions(version: string, releaseDate?: string) {
    const released = daysSinceRelease(releaseDate, today) >= 1
    return (
      <View style={s.formChips}>
        {actionButton(
          t('workBoard.calendar.runFactAudit', 'FACT audit'),
          onRunFactAudit && ((current) => onRunFactAudit(version, current, close)),
          !released
        )}
        {actionButton(
          t('workBoard.calendar.preReviewRegression', 'Pre-submission regression'),
          onRunPreReviewRegression &&
            ((current) => onRunPreReviewRegression(version, current, close))
        )}
        {actionButton(
          t('workBoard.calendar.dataReview', 'Data review'),
          onRunDataReview && ((current) => onRunDataReview(version, current, close)),
          released
        )}
      </View>
    )
  }
  const labels = milestoneLabels(t),
    upcoming = versions.filter((v) => releaseCountdown(v, today)?.urgency === 'urgent')
  const weeks = buildReleaseMonthGrid(
    month,
    mergeCalendarMonthEvents(events, versions, labels),
    today
  )
  function moveMonth(offset: number) {
    setMonth(shiftMonthKey(month, offset))
    select(null)
  }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' })
  const selected = versions.find((v) => v.version === selection?.version)
  const workRows = (rows: MobileWorkBoardItem[]) =>
    rows.map((item) => (
      <ListRow
        key={item.id}
        title={item.title}
        subtitle={item.identifier}
        navigates
        onPress={() => open(item.id)}
      />
    ))
  return (
    <BottomDrawer visible onClose={close}>
      <SheetHeader
        title={
          mode === 'brief'
            ? t('workBoard.brief.title', 'Today’s focus')
            : t('workBoard.calendar.title', 'Release calendar')
        }
        subtitle={today}
        onClose={close}
      />
      {error && (
        <Text accessibilityRole="alert" style={s.summaryLine}>
          {error}
        </Text>
      )}
      {mode === 'brief' ? (
        <>
          {dataReviews.length > 0 && (
            <>
              <SectionHeader
                title={t('workBoard.calendar.observations', 'Post-release observations')}
                count={dataReviews.length}
              />
              <ListGroup>
                {dataReviews.map((v) => (
                  <View key={v.version}>
                    <ListRow
                      title={[
                        v.label,
                        t('workBoard.calendar.reviewWindow', 'Day {{day}} review', {
                          day: v.window.slice(1)
                        })
                      ].join(' · ')}
                      subtitle={t('workBoard.calendar.daysLive', '{{days}} days since release', {
                        days: v.days
                      })}
                    />
                    <View style={s.formChips}>
                      {actionButton(
                        t('workBoard.calendar.startReview', 'Start review'),
                        onRunDataReview &&
                          ((current) => onRunDataReview(v.label, current, close, v.window)),
                        true
                      )}
                      {actionButton(
                        t('workBoard.calendar.observed', 'Mark observed'),
                        onAckDataReview && (() => onAckDataReview(v.version, v.window))
                      )}
                    </View>
                  </View>
                ))}
              </ListGroup>
            </>
          )}
          <SectionHeader title={t('workBoard.decisions', 'Decisions')} count={decisions.length} />
          <ListGroup>{workRows(decisions)}</ListGroup>
          <SectionHeader title={t('workBoard.brief.prAlerts', 'PR alerts')} count={alerts.length} />
          <ListGroup>{workRows(alerts)}</ListGroup>
          <SectionHeader title={t('workBoard.brief.schedule', 'Schedule changes')} count={count} />
          <ListGroup>
            {changes.map((row) => (
              <ListRow
                key={row.key}
                title={row.title}
                subtitle={row.version}
                navigates={!!(row.workItemId || row.version)}
                onPress={
                  row.workItemId
                    ? () => open(row.workItemId!)
                    : row.version
                      ? () => filter(row.version!)
                      : undefined
                }
              />
            ))}
          </ListGroup>
          <SectionHeader
            title={t('workBoard.brief.versions', 'Upcoming releases')}
            count={upcoming.length}
          />
          <ListGroup>
            {upcoming.map((v) => (
              <ListRow
                key={v.version}
                title={versionLabel(v, today, t)}
                navigates
                onPress={() => filter(v.version)}
              />
            ))}
          </ListGroup>
        </>
      ) : (
        <>
          <View style={s.formChips}>
            <FilterChip
              active={!list}
              label={t('workBoard.calendar.monthView', 'Month')}
              onPress={() => setList(false)}
            />
            <FilterChip
              active={list}
              label={t('workBoard.calendar.listView', 'List')}
              onPress={() => setList(true)}
            />
          </View>
          {list ? (
            <ListGroup>
              {versions.map((v) => (
                <View key={v.version}>
                  <ListRow
                    title={versionLabel(v, today, t)}
                    subtitle={[v.qaDate, v.freezeDate, v.releaseDate].filter(Boolean).join(' · ')}
                    navigates
                    onPress={() => filter(v.version)}
                  />
                  {versionActions(v.label || v.version, v.releaseDate)}
                </View>
              ))}
            </ListGroup>
          ) : (
            <>
              <View style={s.cardTop}>
                <NavBarButton
                  icon={ChevronLeft}
                  accessibilityLabel={t('workBoard.calendar.previousMonth', 'Previous month')}
                  onPress={() => moveMonth(-1)}
                />
                <Text style={s.cardTitle}>{month}</Text>
                <NavBarButton
                  icon={ChevronRight}
                  accessibilityLabel={t('workBoard.calendar.nextMonth', 'Next month')}
                  onPress={() => moveMonth(1)}
                />
              </View>
              <View style={{ flexDirection: 'row' }}>
                {weeks[0].days.map((day) => (
                  <Text
                    key={day.date}
                    style={[s.summaryLine, { flex: 1, textAlign: 'center', paddingVertical: 4 }]}
                  >
                    {weekday.format(new Date(day.date))}
                  </Text>
                ))}
              </View>
              {weeks.map(({ days, segments }) => (
                <View
                  key={days[0].date}
                  style={{ borderTopWidth: 1, borderColor: c.borderSubtle, paddingVertical: 4 }}
                >
                  <View style={{ flexDirection: 'row' }}>
                    {days.map((d) => (
                      <Text
                        key={d.date}
                        style={[
                          s.summaryLine,
                          {
                            flex: 1,
                            textAlign: 'center',
                            color: d.isToday
                              ? c.accentBlue
                              : d.inMonth
                                ? c.textPrimary
                                : c.textMuted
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
                        style={{
                          position: 'absolute',
                          left: `${((startCol - 1) * 100) / 7}%`,
                          width: `${((endCol - startCol + 1) * 100) / 7}%`,
                          top: lane * 24 + 2,
                          borderRadius: 5,
                          paddingHorizontal: 3,
                          height: 21,
                          justifyContent: 'center',
                          backgroundColor:
                            event.milestone === 'release' ? c.diffAddedBg : c.agentQuestionTint
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            s.summaryLine,
                            {
                              color:
                                event.milestone === 'release' ? c.statusGreen : c.statusAmberText
                            }
                          ]}
                        >
                          {event.title}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ))}
              {selection && (
                <View style={s.deliverySurface}>
                  <Text style={s.cardTitle}>
                    {selected ? versionLabel(selected, today, t) : selection.title}
                  </Text>
                  <Text style={s.summaryLine}>
                    {selection.title} · {selection.startDate} — {selection.endDate}
                  </Text>
                  {selected && (
                    <Text style={s.summaryLine}>
                      {(['qa', 'freeze', 'release'] as const)
                        .flatMap((m) =>
                          selected[`${m}Date`] ? [`${labels[m]} ${selected[`${m}Date`]}`] : []
                        )
                        .join(' · ')}
                    </Text>
                  )}
                  {selection.version &&
                    versionActions(selected?.label || selection.version, selected?.releaseDate)}
                  {selection.version && (
                    <FilterChip
                      label={t('workBoard.calendar.view', 'View in cockpit')}
                      onPress={() => filter(selection.version!)}
                    />
                  )}
                </View>
              )}
            </>
          )}
        </>
      )}
    </BottomDrawer>
  )
}
