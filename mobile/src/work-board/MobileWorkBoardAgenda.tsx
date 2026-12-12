import { gateLabel, reviewGateLabel } from '../../../src/shared/work-items/release-readiness'
import type { DailyBrief } from '../../../src/shared/work-items/daily-brief'
import { daysSinceRelease } from '../../../src/shared/work-items/data-review'
import { useState, useRef, useEffect } from 'react'
import { Text, View } from 'react-native'
import { MobileWorkBoardMonthGrid } from './MobileWorkBoardMonthGrid'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { Button } from '../ui/components/Button'
import { Banner } from '../ui/components/Banner'
import { SegmentedControl } from '../ui/components/SegmentedControl'
import { IconButton } from '../ui/components/IconButton'
import { Cancel01Icon } from '../ui/icons/icon-set'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { shiftMonthKey } from '../../../src/shared/work-items/release-calendar-grid'
import {
  normalizeVersionKey,
  type ReleaseCalendarEvent,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { milestoneLabels, versionLabel } from './mobile-cockpit'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'
import type { VersionReviewActions } from './version-review-actions'
export function MobileWorkBoardAgenda({
  brief,
  reviewActions,
  mode,
  close,
  today,
  versions,
  events,
  changes,
  count,
  open,
  filter
}: {
  reviewActions?: VersionReviewActions
  brief: DailyBrief
  mode: 'brief' | 'calendar'
  close: () => void
  today: string
  versions: ReleaseVersionEntry[]
  events: ReleaseCalendarEvent[]
  changes: NonNullable<MobileWorkBoardProps['scheduleChanges']>
  count: number
  open: (id: string) => void
  filter: (version: string) => void
}) {
  const { dataReviews, docUpdates: docItems, readyToFinish } = brief
  const decisions = brief.decisionRows
  const alerts = brief.prBlockers.map((b) => b.item)
  const { onRunFactAudit, onRunPreReviewRegression, onRunDataReview, onAckDataReview } =
    reviewActions ?? {}
  const t = useMobileTranslation(),
    c = useUiColors(),
    s = useUiStyles(workBoardStylesSheet)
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
      <Button
        size="sm"
        variant={active ? 'primary' : 'secondary'}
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
    const key = normalizeVersionKey(version) ?? ''
    const row = brief.versions.find((v) => v.version === key)
    const review =
      dataReviews.find((r) => r.version === key && r.dispatch) ??
      dataReviews.find((r) => r.version === key)
    const released = daysSinceRelease(releaseDate, today) >= 1
    return (
      <View style={s.actionInsets}>
        {actionButton(
          t('workBoard.calendar.runFactAudit', 'FACT audit') + ' · ' + gateLabel(row?.fact, t),
          row?.fact
            ? async () => open(row.fact!.id)
            : onRunFactAudit && ((current) => onRunFactAudit(version, current, close)),
          !released
        )}
        {actionButton(
          t('workBoard.calendar.preReviewRegression', 'Pre-submission regression') +
            ' · ' +
            gateLabel(row?.regression, t),
          row?.regression
            ? async () => open(row.regression!.id)
            : onRunPreReviewRegression &&
                ((current) => onRunPreReviewRegression(version, current, close))
        )}
        {actionButton(
          (review?.dispatch
            ? t('workBoard.calendar.viewReview', 'View review')
            : t('workBoard.calendar.dataReview', 'Data review')) +
            ' · ' +
            reviewGateLabel(review, brief.dataReviewAcks[key], t),
          onRunDataReview &&
            ((current) => onRunDataReview(version, current, close, review?.window)),
          released
        )}
        {review?.dispatch &&
          actionButton(
            t('workBoard.calendar.observed', 'Mark observed'),
            onAckDataReview && (() => onAckDataReview(review.version, review.window))
          )}
      </View>
    )
  }
  const labels = milestoneLabels(t),
    upcoming = brief.urgentVersions
  function moveMonth(offset: number) {
    setMonth(shiftMonthKey(month, offset))
    select(null)
  }
  const selected = versions.find((v) => v.version === selection?.version)
  const workRows = (rows: Pick<MobileWorkBoardItem, 'id' | 'title' | 'identifier'>[]) =>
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
    <BottomDrawer visible onClose={close} surfaceColor={c.backgroundGrouped}>
      <View style={s.sheetContent}>
        <View style={s.cardTop}>
          <View style={s.flex}>
            <Text style={s.summaryLine}>{today}</Text>
            <Text style={s.sheetTitle}>
              {mode === 'brief'
                ? t('workBoard.brief.title', 'Today’s focus')
                : t('workBoard.calendar.title', 'Release calendar')}
            </Text>
          </View>
          <IconButton
            variant="tonal"
            icon={Cancel01Icon}
            label={t('common.close', 'Close')}
            onPress={close}
          />
        </View>
        {!!error && (
          <Banner
            tone="danger"
            title={t('components.nativeScreenRecovery.title', 'Something went wrong')}
            message={error}
          />
        )}
        {mode === 'brief' ? (
          <>
            {!!docItems.length && (
              <>
                <SectionHeader
                  title={t('workBoard.docWatch.title', 'PRD / Figma updates')}
                  count={docItems.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>{workRows(docItems)}</ListGroup>
              </>
            )}
            {dataReviews.length > 0 && (
              <>
                <SectionHeader
                  title={t('workBoard.calendar.observations', 'Post-release observations')}
                  count={dataReviews.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>
                  {dataReviews.map((v) => (
                    <View key={v.version + v.window}>
                      <ListRow
                        title={[
                          v.label,
                          t('workBoard.calendar.reviewWindow', 'Day {{day}} review', {
                            day: v.window.slice(1)
                          })
                        ].join(' · ')}
                        subtitle={
                          v.dispatch
                            ? t('workBoard.calendar.reviewRunning', 'Review in progress')
                            : t('workBoard.calendar.daysLive', '{{days}} days since release', {
                                days: v.days
                              })
                        }
                      />
                      <View style={s.actionInsets}>
                        {actionButton(
                          v.dispatch
                            ? t('workBoard.calendar.viewReview', 'View review')
                            : t('workBoard.calendar.startReview', 'Start review'),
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
            {decisions.length > 0 && (
              <>
                <SectionHeader
                  title={t('workBoard.decisions', 'Decisions')}
                  count={decisions.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>{workRows(decisions)}</ListGroup>
              </>
            )}
            {!!readyToFinish.length && (
              <>
                <SectionHeader
                  title={t('workBoard.brief.ready', 'Ready to finish')}
                  count={readyToFinish.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>{workRows(readyToFinish)}</ListGroup>
              </>
            )}
            {alerts.length > 0 && (
              <>
                <SectionHeader
                  title={t('workBoard.brief.prAlerts', 'PR alerts')}
                  count={alerts.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>{workRows(alerts)}</ListGroup>
              </>
            )}
            {changes.length > 0 && (
              <>
                <SectionHeader
                  title={t('workBoard.brief.schedule', 'Schedule changes')}
                  count={count}
                />
                <ListGroup style={{ backgroundColor: c.card }}>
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
              </>
            )}
            {upcoming.length > 0 && (
              <>
                <SectionHeader
                  title={t('workBoard.brief.versions', 'Upcoming releases')}
                  count={upcoming.length}
                />
                <ListGroup style={{ backgroundColor: c.card }}>
                  {upcoming.map((v) => (
                    <ListRow
                      key={v.version}
                      title={[v.label, labels[v.milestone], v.date].join(' · ')}
                      navigates
                      onPress={() => filter(v.version)}
                    />
                  ))}
                </ListGroup>
              </>
            )}
          </>
        ) : (
          <>
            <SegmentedControl
              selected={list ? 'list' : 'month'}
              onSelect={(value) => setList(value === 'list')}
              segments={[
                { value: 'month', label: t('workBoard.calendar.monthView', 'Month') },
                { value: 'list', label: t('workBoard.calendar.listView', 'List') }
              ]}
            />
            {list ? (
              <ListGroup style={{ backgroundColor: c.card }}>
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
                <MobileWorkBoardMonthGrid
                  month={month}
                  today={today}
                  versions={versions}
                  events={events}
                  select={select}
                  selectedId={selection?.id}
                  moveMonth={moveMonth}
                />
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
                      <Button
                        variant="secondary"
                        size="sm"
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
      </View>
    </BottomDrawer>
  )
}
