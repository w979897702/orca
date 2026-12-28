import { errorMessage } from '../../../src/shared/errors/error-message'
import { useReleaseEnabled } from './mobile-cockpit'
import {
  parseWorkVersionInput,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { MobileWorkVersionPicker } from './MobileWorkVersionPicker'
import {
  defaultDeliveryScope,
  type DeliveryScope
} from '../../../src/shared/work-items/delivery-scope'
import { workScopeOptions, workPresetLabels, workReviewLabels } from './work-board-workflow'
import { parseQuickIntakeInput } from '../../../src/shared/work-items/quick-intake'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets,
  type WorkflowPreset,
  type CrossReviewMode
} from '../../../src/shared/work-items/workflow-preset'
import { ChoiceRow } from './WorkBoardControls'
import { StatusLabel } from '../ui/components/Badge'
import { Button } from '../ui/components/Button'
import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Text } from '../ui/components/Text'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../ui/components/TextField'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiColors, useUiStyles } from '../ui/theme/ui-theme'
import { workBoardStylesSheet } from './work-board-styles'
import {
  workBoardPriorityLabel,
  type CreateWork,
  type MobileWorkBoardPriority
} from './work-board-model'

export function MobileWorkBoardCreateSheet({
  versionOptions,
  disconnected,
  onCreate,
  onCreated,
  onClose
}: {
  versionOptions: ReleaseVersionEntry[]
  disconnected: boolean
  onCreate: CreateWork
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const releaseEnabled = useReleaseEnabled()
  const t = useMobileTranslation()
  const colors = useUiColors()
  const styles = useUiStyles(workBoardStylesSheet)
  const [titleOverride, setTitleOverride] = useState('')
  const [deliveryScope, setScope] = useState<DeliveryScope>(defaultDeliveryScope)
  const [presetOverride, setPresetOverride] = useState<WorkflowPreset>()
  const [reviewOverride, setReviewOverride] = useState<CrossReviewMode>()
  const [group, setGroup] = useState('')
  const [priority, setPriority] = useState<MobileWorkBoardPriority>('none')
  const [description, setDescription] = useState('')
  const parsed = parseQuickIntakeInput(description)
  const hasLinks = parsed.resources.length > 0
  const resourceLabels = new Map([
    ['飞书文档', t('workBoard.intake.feishu', 'Feishu document')],
    ['Figma 设计稿', t('workBoard.intake.figma', 'Figma design')],
    ['QSE 缺陷', t('workBoard.intake.qse', 'QSE defect')],
    ['GitHub 链接', t('workBoard.intake.github', 'GitHub link')]
  ])
  const suggestion = hasLinks ? (resourceLabels.get(parsed.title) ?? parsed.title) : ''
  const selectedPreset = presetOverride ?? (hasLinks ? parsed.workflowPreset : 'quick_fix')
  const workflowPreset =
    !releaseEnabled && selectedPreset === 'release' ? 'quick_fix' : selectedPreset
  const release = workflowPreset === 'release'
  const title = titleOverride.trim()
    ? titleOverride
    : release && group.trim()
      ? `${group.trim()} ${workPresetLabels(t).release}`
      : suggestion
  const crossReviewMode = release
    ? 'off'
    : (reviewOverride ?? defaultCrossReviewMode(workflowPreset))
  const [visible, setVisible] = useState(true)
  const createdId = useRef<string | null>(null)
  const close = () => setVisible(false)
  function afterClose() {
    if (createdId.current) {
      onCreated(createdId.current)
    } else {
      onClose()
    }
  }
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState('')
  async function submit() {
    if (disconnected || !title.trim() || submitting.current) {
      return
    }
    const version = releaseEnabled ? parseWorkVersionInput(group, versionOptions) : null
    if (version === undefined || (release && !version)) {
      setError(t('workBoard.versionPicker.invalid', 'Enter a version such as 2.4.0 or 240.'))
      return
    }
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const id = await onCreate({
        title: title.trim(),
        group: version,
        priority,
        deliveryScope: release ? 'client' : deliveryScope,
        workflowPreset,
        crossReviewMode,
        description: description.trim()
      })
      createdId.current = id
      close()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <BottomDrawer
      surfaceColor={colors.backgroundGrouped}
      visible={visible}
      onClose={close}
      onAfterClose={afterClose}
      dismissible={!busy}
      contentScrollable={false}
      fillAvailable
    >
      <View style={styles.detailHeader}>
        <Text variant="title">{t('workBoard.create', 'New Work')}</Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
        <View style={styles.deliverySurface}>
          <TextField
            label={t('workBoard.workTitle', 'Title')}
            value={title}
            onChangeText={setTitleOverride}
            disabled={busy}
          />

          <TextField
            multiline
            label={t('workBoard.description', 'Description')}
            placeholder={t(
              'workBoard.intake.paste',
              'Paste a Feishu PRD, Figma or QSE link, or describe your request…'
            )}
            value={description}
            onChangeText={setDescription}
            disabled={busy}
          />
          {hasLinks && (
            <View style={styles.formChips}>
              {parsed.resources.map((link) => (
                <StatusLabel
                  key={link.url}
                  label={resourceLabels.get(link.name) ?? link.name}
                  tone="info"
                />
              ))}
            </View>
          )}
        </View>
        <View style={styles.deliverySurface}>
          <ChoiceRow
            disabled={busy}
            label={t('workBoard.native.workflowPreset', 'Workflow preset')}
            options={workflowPresets
              .filter((value) => releaseEnabled || value !== 'release')
              .map((value) => ({ value, label: workPresetLabels(t)[value] }))}
            selected={workflowPreset}
            onSelect={setPresetOverride}
          />
          {!release && (
            <>
              <ChoiceRow
                label={t('workBoard.native.deliveryScope', 'Delivery scope')}
                options={workScopeOptions(t)}
                disabled={busy}
                selected={deliveryScope}
                onSelect={setScope}
              />
              <ChoiceRow
                disabled={busy}
                label={t('workBoard.native.crossReviewMode', 'Cross-review')}
                options={crossReviewModes.map((value) => ({
                  value,
                  label: workReviewLabels(t)[value]
                }))}
                selected={crossReviewMode}
                onSelect={setReviewOverride}
              />
            </>
          )}
          <ChoiceRow
            disabled={busy}
            label={t('workBoard.detail.priority', 'Priority')}
            options={(['none', 'low', 'medium', 'high', 'urgent'] as const).map((value) => ({
              value,
              label: workBoardPriorityLabel(value, t)
            }))}
            selected={priority}
            onSelect={setPriority}
          />
        </View>
        {releaseEnabled && (
          <View style={styles.deliverySurface}>
            <MobileWorkVersionPicker
              value={group}
              options={versionOptions}
              change={(v) => {
                setGroup(v)
                setError('')
              }}
              disabled={busy}
            />
          </View>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={styles.formError}>
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <View style={styles.deliveryActions}>
        <View style={styles.flex}>
          <Button
            variant="secondary"
            label={t('common.cancel', 'Cancel')}
            disabled={busy}
            onPress={close}
          />
        </View>
        <View style={styles.flex}>
          <Button
            variant="primary"
            label={t('workBoard.submit', 'Create')}
            disabled={!title.trim() || disconnected || busy}
            loading={busy}
            onPress={() => void submit()}
          />
        </View>
      </View>
    </BottomDrawer>
  )
}
