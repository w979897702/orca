import { EMPTY_PR_STATUSES, prStatusLabel, itemPrs } from './mobile-cockpit'
import { MobileWorkBoardStageSummary } from './MobileWorkBoardStageSummary'
import { Button } from '../ui/components/Button'
import { AlertDialog } from '../ui/components/Dialog'
import { ChoiceRow } from './WorkBoardControls'
import { DeliverySummary } from './MobileWorkBoardDeliverySummary'
import {
  workPresetLabels,
  workReviewLabels,
  workStageLabels,
  type WorkBoardPatch,
  type WorkBoardWorkflowActions
} from './work-board-workflow'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { Check, Circle, CircleDot, CircleMinus } from 'lucide-react-native'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../src/shared/work-items/workflow-stages'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets
} from '../../../src/shared/work-items/workflow-preset'

import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardProps, MobileWorkBoardItem } from './work-board-model'

import { useMobileBoardUsage } from './feature-usage'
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
  const usage = useMobileBoardUsage()
  const t = useMobileTranslation()
  const colors = useUiColors()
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
  const stages: readonly WorkflowStageId[] = workflowStageIds[preset]
  const names = workStageLabels(t, preset)
  const presets = workPresetLabels(t)
  const reviews = workReviewLabels(t)
  const off = reviews.off
  const until = stages.find((id) => id === item.autoPilotUntil)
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
  const states = {
    idle: [Circle, colors.mutedForeground, t('workBoard.stages.idle', 'Not started')],
    in_progress: [CircleDot, colors.brandText, t('workBoard.status.in_progress', 'In progress')],
    done: [Check, colors.successText, t('workBoard.status.done', 'Done')],
    skipped: [CircleMinus, colors.mutedForeground, t('workBoard.stages.skipped', 'Skipped')]
  } as const
  const selectedStage = stages.find((id) => id === picker)
  const status = selectedStage ? (item.workflowStages?.[selectedStage]?.status ?? 'idle') : 'idle'
  const rerun = status === 'done' || status === 'in_progress'
  return (
    <>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.detailContent}>
        {children}
        {!item.directDirectory && (
          <>
            <Text style={styles.deliveryLabel}>
              {t('workBoard.stages.label', 'Workflow stages')} · {stages.length}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.stageStrip}
            >
              {stages.map((id, index) => {
                const status = item.workflowStages?.[id]?.status ?? 'idle'
                const [Icon, stateColor, statusName] = states[status]
                const selected = selectedStage === id
                const color = selected
                  ? colors.brandForeground
                  : status === 'idle'
                    ? colors.foreground
                    : stateColor
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    disabled={busy}
                    accessibilityState={{ disabled: busy, expanded: selectedStage === id }}
                    accessibilityLabel={`${index + 1}. ${names[id]} · ${statusName}`}
                    style={styles.stageTouch}
                    onPress={() => {
                      if (selectedStage !== id) {
                        usage('panel')
                      }
                      toggle(id)
                    }}
                  >
                    <View
                      style={[
                        styles.stageChip,
                        status === 'done' && styles.doneStage,
                        status === 'in_progress' && styles.currentStage,
                        selected && styles.selectedStage
                      ]}
                    >
                      {status === 'idle' ? (
                        <Text style={[styles.summaryLine, { color }]}>{index + 1}</Text>
                      ) : (
                        <Icon size={13} color={color} />
                      )}
                      <Text
                        style={[
                          styles.summaryLine,
                          { color },
                          status === 'skipped' && styles.skippedStage
                        ]}
                      >
                        {names[id]}
                      </Text>
                    </View>
                  </Pressable>
                )
              })}
            </ScrollView>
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
            <View style={[styles.deliverySurface, styles.compactOptions]}>
              <ChoiceRow
                label={t('workBoard.native.workflowPreset', 'Workflow preset')}
                disabled={disabled}
                selected={preset}
                options={workflowPresets.map((value) => ({ value, label: presets[value] }))}
                onSelect={(value) => update({ workflowPreset: value })}
              />
              <ChoiceRow
                label={t('workBoard.native.crossReviewMode', 'Cross-review')}
                disabled={disabled}
                selected={item.crossReviewMode ?? defaultCrossReviewMode(preset)}
                options={crossReviewModes.map((value) => ({ value, label: reviews[value] }))}
                onSelect={(value) => update({ crossReviewMode: value })}
              />
              <ChoiceRow
                label={t('workBoard.autoPilot', 'Auto-pilot')}
                disabled={disabled}
                selected={until ?? 'off'}
                options={[
                  { value: 'off' as const, label: off },
                  ...stages.map((value) => ({
                    value,
                    label: t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: names[value] })
                  }))
                ]}
                onSelect={(value) => setPilot(value === 'off' ? null : value)}
              />
            </View>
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
