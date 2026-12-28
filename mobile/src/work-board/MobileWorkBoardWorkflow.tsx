import { errorMessage } from '../../../src/shared/errors/error-message'
import { releaseProgress } from '../../../src/shared/work-items/release-workflow'
import { workFinishBlockers } from '../../../src/shared/work-items/work-finish-blockers'
import { pendingTodoIds } from '../../../src/shared/work-items/mobile-work-board'
import { PlayIcon } from '../ui/icons/icon-set'
import { finishLabels } from './mobile-finish-check'
import { workStageLabels } from './work-board-workflow'
import { MobileWorkBoardStageActions } from './MobileWorkBoardStageActions'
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
  stageRunHint,
  stageRunBlocker,
  nextWorkStage,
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
  todos,
  children
}: {
  todos: ReactNode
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
  const stages = mainTrackStages(item)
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
        setNotice(errorMessage(error))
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
  const labels = workStageLabels(t, preset)
  const todoIds = actions?.todos?.data ? pendingTodoIds(actions.todos.data) : undefined
  const count = confirmation?.ids?.length ?? todoIds?.length ?? item.todoCount
  const missing = finishLabels(
    t,
    preset,
    workFinishBlockers({ ...item, todoCount: count }, prStatuses)
  )
  const execute = (id: WorkflowStageId) => {
    if (!stageRunBlocker(item, id)) {
      void run((api, current) => api.runStage(item, id, current))
    }
  }
  const nextStage = (ids: readonly WorkflowStageId[]) =>
    nextWorkStage({ ...item, workflowStages: item.workflowStages ?? {} }, ids)?.next
  const mainNext = nextStage(stages)
  const mainHint = stageRunHint(item, mainNext, t)
  function shortcut(next?: WorkflowStageId, hint?: string) {
    if (disabled) {
      return null
    }
    return next ? (
      <Button
        size="sm"
        variant="secondary"
        icon={PlayIcon}
        disabled={!!hint}
        label={t('workBoard.stages.next', 'Run: {{stage}}', { stage: labels[next] })}
        onPress={() => execute(next)}
      />
    ) : null
  }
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
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.detailContent}
      >
        {todos}
        {!item.directDirectory && (
          <>
            <View style={styles.trackHeading}>
              <Text style={[styles.deliveryLabel, styles.flex]}>
                {preset === 'release'
                  ? t('workBoard.native.presetRelease', 'Release management')
                  : preset === 'standard'
                    ? t('workBoard.stages.feature', 'Feature')
                    : t('workBoard.stages.label', 'Workflow stages')}{' '}
                · {preset === 'release' ? releaseProgress(item.workflowStages) : stages.length}
              </Text>
              {preset !== 'release' && shortcut(mainNext, mainHint)}
            </View>
            {!disabled && !!mainHint && <Text style={styles.summaryLine}>{mainHint}</Text>}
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
                  {!collapsed && shortcut(nextStage(tracking))}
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
                  <MobileWorkBoardStageActions
                    item={item}
                    stage={selectedStage}
                    key={selectedStage + (item.workflowStages?.[selectedStage]?.updatedAt ?? '')}
                    name={labels[selectedStage]}
                    disabled={disabled}
                    execute={() => execute(selectedStage)}
                    setStatus={(value) =>
                      void run((api) => api.setStage(item, selectedStage, value), false)
                    }
                  />
                )}
              </View>
            )}
          </>
        )}
        {children}
        {!item.directDirectory && (
          <WorkWorkflowOptions
            item={item}
            disabled={disabled}
            update={update}
            setPilot={setPilot}
          />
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
        <View>
          <View style={styles.finishCheck}>
            <Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={missing.length ? styles.deliveryLabel : styles.finishReady}
            >
              {missing.length
                ? missing.join(' · ')
                : t('workBoard.finish.ready', 'Ready to complete')}
            </Text>
          </View>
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
                label={t('workBoard.delivery.confirmShort', 'Deliver')}
                disabled={disabled || actions?.todos?.loading}
                onPress={() => {
                  if (item.version) {
                    setConfirmation({ version: item.version, ids: todoIds })
                  }
                }}
              />
            </View>
          </View>
        </View>
      )}
      <AlertDialog
        visible={!!confirmation && !ended}
        title={t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
        message={
          missing.length
            ? missing.join('\n')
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
