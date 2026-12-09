import { EMPTY_PR_STATUSES, prStatusLabel, itemPrs } from './mobile-cockpit'
import { MobileWorkBoardStageSummary } from './MobileWorkBoardStageSummary'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { DeliverySummary } from './MobileWorkBoardDeliverySummary'
import {
  workPresetLabels,
  workReviewLabels,
  workStageLabels,
  type WorkBoardPatch,
  type WorkBoardWorkflowActions
} from './work-board-workflow'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { Check, Circle, CircleDot, CircleMinus, Play, RotateCw } from 'lucide-react-native'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../src/shared/work-items/workflow-stages'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets
} from '../../../src/shared/work-items/workflow-preset'
import { FilterChip } from '../components/nav-bar/FilterChip'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardProps, MobileWorkBoardItem } from './work-board-model'

type Picker = 'preset' | 'review' | 'pilot' | WorkflowStageId

export function MobileWorkBoardWorkflow({
  item,
  actions,
  prStatuses = EMPTY_PR_STATUSES,
  onRepair
}: {
  item: MobileWorkBoardItem
  prStatuses?: MobileWorkBoardProps['prStatuses']
  onRepair?: MobileWorkBoardProps['onRepair']
  actions?: WorkBoardWorkflowActions
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(workBoardStylesSheet)
  const [repair, setRepair] = useState<{ url: string; action: 'fix_ci' | 'address_review' } | null>(
    null
  )
  const [picker, setPicker] = useState<Picker | null>(null)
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
  const toggle = (value: Picker) => setPicker(value === picker ? null : value)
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
    idle: [Circle, colors.textMuted, t('workBoard.stages.idle', 'Not started')],
    in_progress: [CircleDot, colors.skillToken, t('workBoard.status.in_progress', 'In progress')],
    done: [Check, colors.statusGreen, t('workBoard.status.done', 'Done')],
    skipped: [CircleMinus, colors.textMuted, t('workBoard.stages.skipped', 'Skipped')]
  } as const
  const selectedStage = stages.find((id) => id === picker)
  const status = selectedStage ? (item.workflowStages?.[selectedStage]?.status ?? 'idle') : 'idle'
  const rerun = status === 'done' || status === 'in_progress'
  return (
    <>
      {!item.directDirectory && (
        <>
          <SectionHeader
            title={t('workBoard.stages.label', 'Workflow stages')}
            count={stages.length}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            contentContainerStyle={styles.stageStrip}
          >
            {stages.map((id, index) => {
              const status = item.workflowStages?.[id]?.status ?? 'idle'
              const [Icon, color, statusName] = states[status]
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  disabled={busy}
                  accessibilityState={{ disabled: busy, expanded: selectedStage === id }}
                  accessibilityLabel={`${index + 1}. ${names[id]} · ${statusName}`}
                  style={styles.stageTouch}
                  onPress={() => toggle(id)}
                >
                  <View style={[styles.stageChip, selectedStage === id && styles.selectedStage]}>
                    {status === 'idle' ? (
                      <Text style={[styles.stageText, { color: colors.textMuted }]}>
                        {index + 1}
                      </Text>
                    ) : (
                      <Icon size={13} color={color} />
                    )}
                    <Text
                      style={[
                        styles.stageText,
                        { color: status === 'skipped' ? colors.textMuted : colors.textPrimary },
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
              <MobileWorkBoardStageSummary item={item} stage={selectedStage} onError={setNotice} />
              {!ended && !item.stageContext?.archived && (
                <>
                  <SheetPrimaryButton
                    size="compact"
                    icon={rerun ? RotateCw : Play}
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
                      <FilterChip
                        label={t('workBoard.stages.markDone', 'Mark as done')}
                        disabled={disabled}
                        onPress={() =>
                          void run((api) => api.setStage(item, selectedStage, 'done'), false)
                        }
                      />
                    )}
                    {status !== 'skipped' && (
                      <FilterChip
                        label={t('workBoard.stages.skip', 'Skip this stage')}
                        disabled={disabled}
                        onPress={() =>
                          void run((api) => api.setStage(item, selectedStage, 'skipped'), false)
                        }
                      />
                    )}
                    {status !== 'idle' && (
                      <FilterChip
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
          <ListGroup>
            <ListRow
              title={t('workBoard.native.workflowPreset', 'Workflow preset')}
              value={presets[preset]}
              disabled={disabled}
              navigates
              onPress={() => toggle('preset')}
            />
            {picker === 'preset' && (
              <View style={styles.pickerChips}>
                {workflowPresets.map((value) => (
                  <FilterChip
                    key={value}
                    label={presets[value]}
                    active={value === preset}
                    onPress={() => update({ workflowPreset: value })}
                  />
                ))}
              </View>
            )}
            <ListRow
              title={t('workBoard.native.crossReviewMode', 'Cross-review')}
              value={reviews[item.crossReviewMode ?? defaultCrossReviewMode(preset)]}
              disabled={disabled}
              navigates
              onPress={() => toggle('review')}
            />
            {picker === 'review' && (
              <View style={styles.pickerChips}>
                {crossReviewModes.map((value) => (
                  <FilterChip
                    key={value}
                    label={reviews[value]}
                    active={value === (item.crossReviewMode ?? defaultCrossReviewMode(preset))}
                    onPress={() => update({ crossReviewMode: value })}
                  />
                ))}
              </View>
            )}
            <ListRow
              title={t('workBoard.autoPilot', 'Auto-pilot')}
              value={
                until
                  ? t('workBoard.pilot.until', 'Auto to {{stage}}', { stage: names[until] })
                  : off
              }
              disabled={disabled}
              navigates
              onPress={() => toggle('pilot')}
            />
            {picker === 'pilot' && (
              <View style={styles.pickerChips}>
                <FilterChip label={off} active={!until} onPress={() => setPilot(null)} />
                {stages.map((id) => (
                  <FilterChip
                    key={id}
                    label={names[id]}
                    active={id === until}
                    onPress={() => setPilot(id)}
                  />
                ))}
              </View>
            )}
          </ListGroup>
        </>
      )}
      <DeliverySummary item={item} onError={setNotice} />
      {itemPrs(item, prStatuses).map(({ url, pr }) => (
        <View key={url} style={styles.deliverySurface}>
          <Text style={styles.deliveryText}>{pr.title || url}</Text>
          <Text style={styles.summaryLine}>{prStatusLabel(pr, t)}</Text>
          {pr.needsAttention && !pr.error && (
            <View style={styles.formChips}>
              {pr.ciState === 'failing' && (
                <FilterChip
                  disabled={disabled || !onRepair}
                  label={t('workBoard.sentinel.fixCi', 'Dispatch CI fix')}
                  onPress={() => setRepair({ url, action: 'fix_ci' })}
                />
              )}
              {pr.reviewState === 'changes_requested' && (
                <FilterChip
                  disabled={disabled || !onRepair}
                  label={t('workBoard.sentinel.fixReview', 'Dispatch review fixes')}
                  onPress={() => setRepair({ url, action: 'address_review' })}
                />
              )}
            </View>
          )}
          {repair?.url === url && onRepair && (
            <View style={styles.formChips}>
              <FilterChip label={t('common.cancel', 'Cancel')} onPress={() => setRepair(null)} />
              <FilterChip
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
      {!ended && !confirmation && (
        <View style={styles.deliveryActions}>
          <FilterChip
            label={t('workBoard.delivery.return', 'Return to in progress')}
            disabled={disabled || item.status === 'in_progress'}
            onPress={() => update({ status: 'in_progress' })}
          />
          <SheetPrimaryButton
            size="compact"
            label={t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
            disabled={disabled}
            onPress={() => {
              if (item.version) {
                setConfirmation({ version: item.version })
              }
            }}
          />
        </View>
      )}
      {confirmation && !ended && (
        <ListGroup>
          <ListRow
            title={
              confirmation.ids
                ? t(
                    'workBoard.native.thereAreValue0OpenTodosOrDraftsCompleteThisWork',
                    'There are {{value0}} open to-dos or drafts. Complete this Work?',
                    { value0: confirmation.ids.length }
                  )
                : t(
                    'workBoard.panel.confirmDelivery',
                    'Mark {{identifier}} as done and remove it from active Work?',
                    { identifier: item.identifier }
                  )
            }
          />
          <ListRow
            title={t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
            disabled={disabled}
            accent
            onPress={() =>
              update({ status: 'done', confirmedTodoIds: confirmation.ids }, confirmation.version)
            }
          />
          <ListRow
            title={t('common.cancel', 'Cancel')}
            onPress={() => setConfirmation(undefined)}
          />
        </ListGroup>
      )}
      {!!notice && (
        <Text accessibilityRole="alert" style={styles.formError}>
          {notice}
        </Text>
      )}
    </>
  )
}
