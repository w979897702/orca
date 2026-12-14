import { MobileWorkBoardTrackingMenu } from './MobileWorkBoardTrackingMenu'
import { WorkWorkflowOptions } from './WorkWorkflowOptions'
import { EMPTY_PR_STATUSES, prStatusLabel, itemPrs } from './mobile-cockpit'
import { MobileWorkBoardStageSummary } from './MobileWorkBoardStageSummary'
import { Button } from '../ui/components/Button'
import { AlertDialog } from '../ui/components/Dialog'
import { DeliverySummary } from './MobileWorkBoardDeliverySummary'
import type { WorkBoardPatch, WorkBoardWorkflowActions } from './work-board-workflow'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import {
  mainTrackStages,
  trackingTrackStages,
  hasTrackingProgress,
  isTrackingTrackSkipped,
  isTrackingTrackStage,
  type WorkflowStageId
} from '../../../src/shared/work-items/workflow-stages'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardProps, MobileWorkBoardItem } from './work-board-model'

import { MobileWorkBoardStageStrip } from './MobileWorkBoardStageStrip'
export function MobileWorkBoardWorkflow({
  item,
  actions,
  prStatuses = EMPTY_PR_STATUSES,
  onRepair,
  children
}: {
  children: ReactNode
  item: MobileWorkBoardItem
  prStatuses?: MobileWorkBoardProps['prStatuses']
  onRepair?: MobileWorkBoardProps['onRepair']
  actions?: WorkBoardWorkflowActions
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const [repair, setRepair] = useState<{ url: string; action: 'fix_ci' | 'address_review' } | null>(
    null
  )
  const [picker, setPicker] = useState<WorkflowStageId | null>(null)
  const [confirmation, setConfirmation] = useState<{ version: number; ids?: string[] }>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const request = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      request.current = null
    },
    []
  )
  const preset = item.workflowPreset ?? 'standard'
  const stages = mainTrackStages(preset)
  const tracking = trackingTrackStages(preset)
  const skipped = isTrackingTrackSkipped(item.workflowStages)
  const [expanded, setExpanded] = useState(false)
  const collapsed = skipped || (item.deliveryScope === 'server' && !expanded)
  function setTracking(status: 'idle' | 'skipped') {
    void run(async (api, current) => {
      for (const id of tracking) {
        if (!current()) {
          return
        }
        await api.setStage(item, id, status)
      }
      if (current()) {
        setExpanded(false)
      }
    })
  }
  const ended = item.status === 'done' || item.status === 'canceled'
  const disabled = ended || !!item.stageContext?.archived || busy || !actions || !item.version
  const toggle = (value: WorkflowStageId) => setPicker(value === picker ? null : value)
  async function run(
    operation: (api: WorkBoardWorkflowActions, current: () => boolean) => Promise<void>,
    collapse = true
  ) {
    if (disabled || !actions || request.current) {
      return
    }
    const token = Symbol()
    request.current = token
    const current = () => request.current === token
    setBusy(true)
    setNotice('')
    setConfirmation(undefined)
    try {
      await operation(actions, current)
      if (current() && collapse) {
        setPicker(null)
      }
    } catch (error) {
      if (current()) {
        setNotice(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (current()) {
        request.current = null
        setBusy(false)
      }
    }
  }
  function update(patch: WorkBoardPatch, version = item.version) {
    if (version === undefined) {
      return
    }
    void run(async (api, current) => {
      const result = await api.update(item.id, version, patch)
      if (!current()) {
        return
      }
      if (result.confirmation) {
        setConfirmation({ version, ids: result.confirmation })
      }
      if (result.contextSyncWarning) {
        setNotice(result.contextSyncWarning)
      }
    })
  }
  const setPilot = (stage: WorkflowStageId | null) =>
    void run(async (api, current) => {
      const result = await api.setPilot(item.id, stage)
      if (result.contextSyncWarning && current()) {
        setNotice(result.contextSyncWarning)
      }
    })
  const selectedStage =
    picker &&
    (stages.includes(picker) ||
      (preset === 'standard' && !collapsed && isTrackingTrackStage(picker)))
      ? picker
      : null
  const status = selectedStage ? (item.workflowStages?.[selectedStage]?.status ?? 'idle') : 'idle'
  const rerun = status === 'done' || status === 'in_progress'
  const strip = (ids: readonly WorkflowStageId[]) => (
    <MobileWorkBoardStageStrip
      item={item}
      ids={ids}
      busy={busy}
      selectedStage={selectedStage}
      toggle={toggle}
    />
  )
  return (
    <>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.detailContent}>
        {children}
        {!item.directDirectory && (
          <>
            <Text style={styles.deliveryLabel}>
              {preset === 'standard'
                ? t('workBoard.stages.feature', 'Feature')
                : t('workBoard.stages.label', 'Workflow stages')}{' '}
              · {stages.length}
            </Text>
            {strip(stages)}
            {preset === 'standard' && (
              <>
                <View style={styles.trackHeading}>
                  <Text style={[styles.deliveryLabel, styles.flex]}>
                    {collapsed
                      ? skipped
                        ? t('workBoard.stages.trackingSkipped', 'Tracking skipped')
                        : t(
                            'workBoard.stages.serverSkip',
                            'Tracking skipped by default for server only'
                          )
                      : `${t('workBoard.stages.tracking', 'Tracking')} · ${tracking.length}`}
                  </Text>
                  {collapsed && !skipped ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      label={t('workBoard.stages.expand', 'Expand')}
                      onPress={() => setExpanded(true)}
                    />
                  ) : skipped ? (
                    !ended &&
                    !item.stageContext?.archived && (
                      <Button
                        variant="secondary"
                        size="sm"
                        label={t('workBoard.stages.restore', 'Restore')}
                        disabled={disabled}
                        onPress={() => setTracking('idle')}
                      />
                    )
                  ) : (
                    !disabled && (
                      <MobileWorkBoardTrackingMenu
                        hasProgress={hasTrackingProgress(item.workflowStages)}
                        onSkip={() => setTracking('skipped')}
                      />
                    )
                  )}
                </View>
                {!collapsed && strip(tracking)}
              </>
            )}
            {selectedStage && (
              <View style={styles.deliverySurface}>
                <MobileWorkBoardStageSummary
                  item={item}
                  stage={selectedStage}
                  onError={setNotice}
                />
                {!ended && !item.stageContext?.archived && (
                  <>
                    <Button
                      variant="primary"
                      disabled={disabled}
                      label={
                        rerun
                          ? t('workBoard.panel.rerun', 'Run again')
                          : t('workBoard.stages.run', 'Run this stage')
                      }
                      onPress={() =>
                        void run((api, current) => api.runStage(item, selectedStage, current))
                      }
                    />
                    <View style={styles.formChips}>
                      {status !== 'done' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          label={t('workBoard.stages.markDone', 'Mark as done')}
                          disabled={disabled}
                          onPress={() =>
                            void run((api) => api.setStage(item, selectedStage, 'done'), false)
                          }
                        />
                      )}
                      {status !== 'skipped' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          label={t('workBoard.stages.skip', 'Skip this stage')}
                          disabled={disabled}
                          onPress={() =>
                            void run((api) => api.setStage(item, selectedStage, 'skipped'), false)
                          }
                        />
                      )}
                      {status !== 'idle' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          label={t('workBoard.stages.reset', 'Reset to not started')}
                          disabled={disabled}
                          onPress={() =>
                            void run((api) => api.setStage(item, selectedStage, 'idle'), false)
                          }
                        />
                      )}
                    </View>
                  </>
                )}
              </View>
            )}
            <WorkWorkflowOptions
              item={item}
              disabled={disabled}
              update={update}
              setPilot={setPilot}
            />
          </>
        )}
        <DeliverySummary item={item} onError={setNotice} />
        {itemPrs(item, prStatuses, true).map(({ url, pr }) => (
          <View key={url} style={styles.deliverySurface}>
            <Text style={styles.deliveryText}>{pr.title || url}</Text>
            <Text style={styles.summaryLine}>{prStatusLabel(pr, t)}</Text>
            {pr.needsAttention && !pr.error && (
              <View style={styles.formChips}>
                {pr.ciState === 'failing' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled || !onRepair}
                    label={t('workBoard.sentinel.fixCi', 'Dispatch CI fix')}
                    onPress={() => setRepair({ url, action: 'fix_ci' })}
                  />
                )}
                {pr.reviewState === 'changes_requested' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled || !onRepair}
                    label={t('workBoard.sentinel.fixReview', 'Dispatch review fixes')}
                    onPress={() => setRepair({ url, action: 'address_review' })}
                  />
                )}
              </View>
            )}
            {repair?.url === url && onRepair && (
              <View style={styles.formChips}>
                <Button
                  variant="secondary"
                  size="sm"
                  label={t('common.cancel', 'Cancel')}
                  onPress={() => setRepair(null)}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  label={t('common.confirm', 'Confirm')}
                  onPress={() => {
                    setRepair(null)
                    void run((_api, current) => onRepair(item, url, repair.action, current))
                  }}
                />
              </View>
            )}
          </View>
        ))}
        {!!notice && (
          <Text accessibilityRole="alert" style={styles.formError}>
            {notice}
          </Text>
        )}
      </ScrollView>
      {!ended && (
        <View style={styles.deliveryActions}>
          <View style={styles.flex}>
            <Button
              size="compact"
              variant="secondary"
              label={t('workBoard.delivery.return', 'Return to in progress')}
              disabled={disabled || item.status === 'in_progress'}
              onPress={() => update({ status: 'in_progress' })}
            />
          </View>
          <View style={styles.flex}>
            <Button
              size="compact"
              variant="primary"
              label={t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
              disabled={disabled}
              onPress={() => {
                if (item.version) {
                  setConfirmation({ version: item.version })
                }
              }}
            />
          </View>
        </View>
      )}
      <AlertDialog
        visible={!!confirmation && !ended}
        title={t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
        message={
          confirmation?.ids
            ? t(
                'workBoard.native.thereAreValue0OpenTodosOrDraftsCompleteThisWork',
                'There are {{value0}} open to-dos or drafts. Complete this Work?',
                { value0: confirmation?.ids.length }
              )
            : t(
                'workBoard.panel.confirmDelivery',
                'Mark {{identifier}} as done and remove it from active Work?',
                { identifier: item.identifier }
              )
        }
        cancelLabel={t('common.cancel', 'Cancel')}
        onCancel={() => setConfirmation(undefined)}
        action={{
          label: t('common.confirm', 'Confirm'),
          onPress: () => {
            if (confirmation) {
              update({ status: 'done', confirmedTodoIds: confirmation.ids }, confirmation.version)
            }
          }
        }}
      />
    </>
  )
}
