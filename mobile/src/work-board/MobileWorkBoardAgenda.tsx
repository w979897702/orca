import { AgendaDocuments } from './MobileDocWatchCard'
import { MobileMyOpenPrs } from './MobileMyOpenPrs'
import { releaseProgress } from '../../../src/shared/work-items/release-workflow'
import { workStageLabels } from './work-board-workflow'
import type { DailyBrief } from '../../../src/shared/work-items/daily-brief'
import { daysSinceRelease, reviewWindows } from '../../../src/shared/work-items/data-review'
import { useEffect, useState } from 'react'
import { useAgendaAction } from './use-agenda-action'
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
  items,
  onDocAction,
  waitingList,
  reviewActions,
  mode,
  myOpenPrs,
  onRefreshPrs,
  docWatch,
  sourceError,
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
  waitingList?: React.ReactNode
  items: MobileWorkBoardProps['items']
  onDocAction?: MobileWorkBoardProps['onDocAction']
  brief: DailyBrief
  mode: 'brief' | 'calendar' | 'docs' | 'prs'
  myOpenPrs?: MobileWorkBoardProps['myOpenPrs']
  onRefreshPrs?: MobileWorkBoardProps['onRefreshPrs']
  docWatch: MobileWorkBoardProps['docWatch']
  sourceError: string
  close: () => void
  today: string
  versions: ReleaseVersionEntry[]
  events: ReleaseCalendarEvent[]
  changes: NonNullable<MobileWorkBoardProps['scheduleChanges']>
  count: number
  open: (id: string, target?: 'details') => void
  filter: (version: string) => void
}) {
  const { dataReviews, readyToFinish } = brief
  const docItems = mode === 'docs' ? brief.allDocUpdates : brief.docUpdates
  const [openedWithDocs] = useState(docItems.length > 0)
  const empty = mode === 'docs' || (mode === 'brief' && !brief.totalFocusCount && !waitingList)
  useEffect(() => {
    if (openedWithDocs && empty && !docItems.length && !sourceError) {
      close()
    }
  }, [openedWithDocs, empty, docItems.length, sourceError, close])
  const decisions = brief.decisionRows
  const alerts = brief.prBlockers
  const { onRunFactAudit, onRunPreReviewRegression, onRunDataReview, onAckDataReview } =
    reviewActions ?? {}
  const t = useMobileTranslation(),
    c = useUiColors(),
    s = useUiStyles(workBoardStylesSheet)
  const [month, setMonth] = useState(today.slice(0, 7)),
    [list, setList] = useState(false),
    [selection, select] = useState<ReleaseCalendarEvent | null>(null)
  const { actionButton, error } = useAgendaAction()
  function versionActions(version: string, releaseDate?: string) {
    const key = normalizeVersionKey(version) ?? ''
    const row = brief.versions.find((v) => v.version === key)
    const released = daysSinceRelease(releaseDate, today) >= 1
    const stages = workStageLabels(t, 'release')
    const release = row?.release
    const heading = `${t('workBoard.native.presetRelease', 'Release management')} · ${releaseProgress(release?.workflowStages)}`
    return (
      <View style={s.actionInsets}>
        {release ? (
          actionButton(`${heading} · ${release.identifier}`, async () =>
            open(release.id, 'details')
          )
        ) : (
          <Text style={s.deliveryLabel}>{heading}</Text>
        )}
        {actionButton(
          stages.fact_audit,
          onRunFactAudit && ((current) => onRunFactAudit(version, current, close)),
          !released
        )}
        {actionButton(
          stages.pre_review_regression,
          onRunPreReviewRegression &&
            ((current) => onRunPreReviewRegression(version, current, close))
        )}
        {reviewWindows.map((window) => {
          const review = dataReviews.find((r) => r.version === key && r.window === window)
          const observed = brief.dataReviewAcks[key]?.[window]
          const label = stages[`data_review_${window}`]
          return (
            <View key={window} style={s.formChips}>
              {actionButton(
                observed ? label + ' · ' + t('workBoard.sentinel.seen', 'Observed') : label,
                onRunDataReview && ((current) => onRunDataReview(version, current, close, window)),
                !!review && !review.dispatch
              )}
              {review &&
                actionButton(
                  t('workBoard.calendar.observed', 'Mark observed'),
                  onAckDataReview && (() => onAckDataReview(version, window))
                )}
            </View>
          )
        })}
        {row?.legacy.map((work) => (
          <View key={work.id}>
            {actionButton(work.title, async () => open(work.id, 'details'))}
          </View>
        ))}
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
  function section(title: string, rows: React.ReactNode[]) {
    return rows.length ? (
      <>
        <SectionHeader title={title} count={rows.length} />
        <ListGroup style={{ backgroundColor: c.card }}>{rows}</ListGroup>
      </>
    ) : null
  }
  const workRow = (
    item: Pick<MobileWorkBoardItem, 'id' | 'title' | 'identifier'>,
    target?: 'details',
    reason?: string
  ) => (
    <ListRow
      key={item.id}
      title={item.title}
      subtitle={reason ? `${item.identifier} · ${reason}` : item.identifier}
      navigates
      onPress={() => open(item.id, target)}
    />
  )
  const docsTitle = t('workBoard.docWatch.title', 'PRD / Figma updates')
  const documents = docItems.length > 0 && (
    <>
      <SectionHeader
        title={mode === 'docs' ? t('workBoard.schedule.allVersions', 'All versions') : docsTitle}
        count={docItems.length}
      />
      <AgendaDocuments {...{ items, docItems, docWatch, onDocAction, close, open }} />
    </>
  )
  return (
    <BottomDrawer visible onClose={close} surfaceColor={c.backgroundGrouped}>
      <View style={s.sheetContent}>
        <View style={s.cardTop}>
          <View style={s.flex}>
            {mode !== 'prs' && <Text style={s.summaryLine}>{today}</Text>}
            <Text style={s.sheetTitle}>
              {mode === 'prs'
                ? `${t('workBoard.myPrs.title', 'My open PRs')} · ${myOpenPrs?.issueCount ?? 0}`
                : mode === 'docs'
                  ? docsTitle
                  : mode === 'brief'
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
        {mode !== 'prs' && !!(error || sourceError) && (
          <Banner
            tone="danger"
            title={t('components.nativeScreenRecovery.title', 'Something went wrong')}
            message={error || sourceError}
          />
        )}
        {mode === 'prs' ? (
          <MobileMyOpenPrs snapshot={myOpenPrs} refresh={onRefreshPrs} open={open} />
        ) : mode === 'docs' ? (
          documents
        ) : mode === 'brief' ? (
          <>
            {waitingList}
            {documents}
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
                          v.dispatch
                            ? async () => open(v.dispatch!.workId)
                            : onRunDataReview &&
                                ((current) => onRunDataReview(v.label, current, close, v.window)),
                          true
                        )}
                        {actionButton(
                          t('workBoard.calendar.observed', 'Mark observed'),
                          onAckDataReview && (() => onAckDataReview(v.label, v.window))
                        )}
                      </View>
                    </View>
                  ))}
                </ListGroup>
              </>
            )}
            {section(
              t('workBoard.decisions', 'Decisions'),
              decisions.map((item) => workRow(item))
            )}
            {section(
              t('workBoard.brief.ready', 'Ready to finish'),
              readyToFinish.map((item) => workRow(item, 'details'))
            )}
            {section(
              t('workBoard.brief.prAlerts', 'PR alerts'),
              alerts.map(({ item, reason }) =>
                workRow(
                  item,
                  'details',
                  reason === 'ci'
                    ? t('workBoard.sentinel.ciFailed', 'CI failed')
                    : t('workBoard.sentinel.reviewChanges', 'Review changes requested')
                )
              )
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
