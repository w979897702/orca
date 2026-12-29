import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useWindowSafeAreaInsets } from '../layout/side-safe-area'
import { useResponsiveLayout } from '../layout/responsive-layout'
import { space } from '../ui/theme/tokens'
import { StatusLabel } from '../ui/components/Badge'
import { Button } from '../ui/components/Button'
import { IconButton } from '../ui/components/IconButton'
import { Cancel01Icon } from '../ui/icons/icon-set'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import { milestoneLabels } from './mobile-cockpit'
import { releaseProgress, releaseStages } from '../../../src/shared/work-items/release-workflow'
import { workStageLabels } from './work-board-workflow'
import type { DailyBrief } from '../../../src/shared/work-items/daily-brief'
import { daysSinceRelease, reviewWindows } from '../../../src/shared/work-items/data-review'
import { normalizeVersionKey } from '../../../src/shared/work-items/release-calendar'
import type { MobileWorkBoardItem } from './work-board-model'
import type { VersionReviewActions } from './version-review-actions'
import { useAgendaAction } from './use-agenda-action'

export function useAgendaVersions({
  brief,
  today,
  reviewActions,
  close,
  open,
  filter
}: {
  brief: DailyBrief
  today: string
  reviewActions?: VersionReviewActions
  close: () => void
  open: (work: string | MobileWorkBoardItem, target?: 'details' | 'session') => void
  filter: (version: string) => void
}) {
  const { dataReviews } = brief
  const {
    onCreateRelease,
    onRunFactAudit,
    onRunPreReviewRegression,
    onRunDataReview,
    onAckDataReview
  } = reviewActions ?? {}
  const t = useMobileTranslation()
  const c = useUiColors()
  const s = useUiStyles(workBoardStylesSheet)
  const agenda = useAgendaAction()
  const panelActions = useAgendaAction(true)
  const [versionKey, setVersionKey] = useState<string>()
  const labels = milestoneLabels(t),
    upcoming = brief.urgentVersions
  const version = upcoming.find((v) => v.version === versionKey)
  const insets = useWindowSafeAreaInsets()
  const { isWideLayout, modalMaxWidth } = useResponsiveLayout()
  const heading = t('workBoard.native.presetRelease', 'Release management')
  const overdue = (days: number) =>
    t('workBoard.brief.overdue', '{{days}} days overdue', { days: -days })
  function closeVersion() {
    panelActions.reset()
    setVersionKey(undefined)
  }

  function versionActions(version: string, releaseDate?: string, panel = false) {
    const { actionButton } = panel ? panelActions : agenda
    const key = normalizeVersionKey(version) ?? ''
    const row = brief.versions.find((v) => v.version === key)
    const released = daysSinceRelease(releaseDate ?? row?.entry?.releaseDate, today) >= 1
    const stages = workStageLabels(t, 'release')
    const release = row?.release
    const states = {
      idle: '',
      in_progress: t('workBoard.status.in_progress', 'In progress'),
      done: t('workBoard.status.done', 'Done'),
      skipped: t('workBoard.stages.skipped', 'Skipped')
    }
    const title = [heading, releaseProgress(release?.workflowStages)].join(' · ')
    const inlineRow = !panel && s.inlineReleaseRow
    return (
      <View style={panel ? s.sheetContent : s.actionInsets}>
        <Text style={[panel ? s.cardTitle : s.deliveryLabel, inlineRow]}>{title}</Text>
        <View style={[s.formChips, inlineRow]}>
          {release ? (
            <>
              {actionButton(
                [t('workBoard.brief.openRelease', 'Open release Work'), release.identifier].join(
                  ' · '
                ),
                async () => open(release.id, 'session'),
                panel
              )}
              {actionButton(t('common.details', 'Details'), async () =>
                open(release.id, 'details')
              )}
            </>
          ) : (
            actionButton(
              t('workBoard.brief.createReleaseWork', 'Create release Work'),
              onCreateRelease &&
                (async (current) => {
                  const item = await onCreateRelease(version)
                  if (!item) {
                    throw new Error(
                      t('workBoard.detail.refreshTask', 'Refresh the task and try again.')
                    )
                  }
                  if (current()) {
                    open(item, 'session')
                  }
                }),
              panel
            )
          )}
        </View>
        {panel && !release && (
          <Text style={s.deliveryLabel}>
            {t(
              'workBoard.brief.createRelease',
              'Creating the release Work starts no stages. Starting a stage also creates the Work if needed.'
            )}
          </Text>
        )}
        {releaseStages.map((stage) => {
          const window = reviewWindows.find((w) => stage === `data_review_${w}`)
          const review = window && dataReviews.find((r) => r.version === key && r.window === window)
          const observed = window && brief.dataReviewAcks[key]?.[window]
          const state = release?.workflowStages?.[stage]?.status ?? 'idle'
          const label = [
            stages[stage],
            states[state],
            observed && t('workBoard.sentinel.seen', 'Observed')
          ]
            .filter(Boolean)
            .join(' · ')
          const run = window
            ? onRunDataReview
            : stage === 'fact_audit'
              ? onRunFactAudit
              : onRunPreReviewRegression
          return (
            <View key={stage} style={s.formChips}>
              {actionButton(
                label,
                run && ((current) => run(version, current, close, window)),
                window
                  ? !!review && !review.dispatch
                  : stage === 'fact_audit' && !released && !panel
              )}
              {review &&
                actionButton(
                  t('workBoard.calendar.observed', 'Mark observed'),
                  onAckDataReview && (() => onAckDataReview(version, review.window))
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
  const subSheet = version && {
    close: closeVersion,
    content: (
      <View
        style={[
          s.releaseOverlay,
          {
            paddingBottom: Math.max(insets.bottom, space[3]),
            paddingHorizontal: Math.max(insets.left, insets.right, space[3])
          }
        ]}
        accessibilityViewIsModal
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={closeVersion} accessible={false} />
        <View style={[s.releasePanel, isWideLayout && { maxWidth: modalMaxWidth }]}>
          <View style={s.cardTop}>
            <View style={s.flex}>
              <View style={s.formChips}>
                <Text style={s.sheetTitle}>{version.label}</Text>
                {version.days < 0 && <StatusLabel tone="warning" label={overdue(version.days)} />}
              </View>
              <Text style={s.summaryLine}>
                {[
                  labels[version.milestone],
                  version.date,
                  t('workBoard.brief.completed', '{{done}} / {{total}} completed', {
                    done: version.done,
                    total: version.total
                  })
                ].join(' · ')}
              </Text>
            </View>
            <IconButton
              variant="tonal"
              icon={Cancel01Icon}
              label={t('common.close', 'Close')}
              onPress={closeVersion}
            />
          </View>
          <ScrollView>
            {!!panelActions.error && (
              <Text accessibilityRole="alert" style={s.formError}>
                {panelActions.error}
              </Text>
            )}
            {versionActions(version.label, undefined, true)}
          </ScrollView>
          <Button
            variant="secondary"
            size="sm"
            label={t('workBoard.brief.filterVersion', 'Filter the workbench by this version')}
            onPress={() => filter(version.version)}
          />
        </View>
      </View>
    )
  }
  const upcomingList = upcoming.length > 0 && (
    <>
      <SectionHeader
        title={t('workBoard.brief.versions', 'Upcoming releases')}
        count={upcoming.length}
      />
      <ListGroup style={{ backgroundColor: c.card }}>
        {upcoming.map((v) => {
          const release = brief.versions.find((r) => r.version === v.version)?.release
          return (
            <ListRow
              key={v.version}
              title={[v.label, labels[v.milestone], v.date].join(' · ')}
              subtitleLines={1}
              subtitle={[
                v.days < 0 && overdue(v.days),
                v.decisions > 0 &&
                  t('workBoard.brief.decisions', 'Awaiting decision: {{count}}', {
                    count: v.decisions
                  }),
                heading,
                releaseProgress(release?.workflowStages),
                release?.identifier
              ]
                .filter(Boolean)
                .join(' · ')}
              navigates
              onPress={() => setVersionKey(v.version)}
            />
          )
        })}
      </ListGroup>
    </>
  )
  return {
    subSheet,
    versionActions,
    upcomingList,
    actionButton: agenda.actionButton,
    error: agenda.error
  }
}
