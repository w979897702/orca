import { workPresetLabels, workReviewLabels } from './work-board-workflow'
import { parseQuickIntakeInput } from '../../../src/shared/work-items/quick-intake'
import {
  crossReviewModes,
  defaultCrossReviewMode,
  workflowPresets,
  type WorkflowPreset,
  type CrossReviewMode
} from '../../../src/shared/work-items/workflow-preset'
import { FilterChip } from '../components/nav-bar/FilterChip'
import { useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { SectionHeader } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { workBoardStylesSheet } from './work-board-styles'
import {
  workBoardPriorityLabel,
  type CreateWork,
  type MobileWorkBoardPriority
} from './work-board-model'

export function MobileWorkBoardCreateSheet({
  groups,
  disconnected,
  onCreate,
  onCreated,
  onClose
}: {
  groups: string[]
  disconnected: boolean
  onCreate: CreateWork
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(workBoardStylesSheet)
  const [titleOverride, setTitleOverride] = useState('')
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
  const title = titleOverride.trim() ? titleOverride : suggestion
  const workflowPreset = presetOverride ?? (hasLinks ? parsed.workflowPreset : 'quick_fix')
  const crossReviewMode = reviewOverride ?? defaultCrossReviewMode(workflowPreset)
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
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const id = await onCreate({
        title: title.trim(),
        group: group.trim() || null,
        priority,
        workflowPreset,
        crossReviewMode,
        description: description.trim()
      })
      createdId.current = id
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <BottomDrawer visible={visible} onClose={close} onAfterClose={afterClose} dismissible={!busy}>
      <SheetHeader
        title={t('workBoard.create', 'New Work')}
        leading={{ label: t('common.cancel', 'Cancel'), disabled: busy, onPress: close }}
        trailing={{
          label: t('workBoard.submit', 'Create'),
          disabled: !title.trim() || disconnected || busy,
          busy,
          onPress: () => void submit()
        }}
      />
      <TextField
        label={t('workBoard.workTitle', 'Title')}
        value={title}
        onChangeText={setTitleOverride}
        editable={!busy}
      />
      <SectionHeader title={t('workBoard.description', 'Description')} />
      <TextField
        multiline
        accessibilityLabel={t('workBoard.description', 'Description')}
        placeholder={t(
          'workBoard.intake.paste',
          'Paste a Feishu PRD, Figma or QSE link, or describe your request…'
        )}
        value={description}
        onChangeText={setDescription}
        editable={!busy}
      />
      {hasLinks && (
        <View style={styles.repoRow}>
          {parsed.resources.map((link) => (
            <Text key={link.url} numberOfLines={1} style={styles.signal}>
              {resourceLabels.get(link.name) ?? link.name}
            </Text>
          ))}
        </View>
      )}
      <SectionHeader title={t('workBoard.native.workflowPreset', 'Workflow preset')} />
      <View style={styles.formChips}>
        {workflowPresets.map((preset) => (
          <FilterChip
            key={preset}
            active={workflowPreset === preset}
            disabled={busy}
            label={workPresetLabels(t)[preset]}
            onPress={() => setPresetOverride(preset)}
          />
        ))}
      </View>
      <SectionHeader title={t('workBoard.native.crossReviewMode', 'Cross-review')} />
      <View style={styles.formChips}>
        {crossReviewModes.map((mode) => (
          <FilterChip
            key={mode}
            active={crossReviewMode === mode}
            disabled={busy}
            label={workReviewLabels(t)[mode]}
            onPress={() => setReviewOverride(mode)}
          />
        ))}
      </View>
      <SectionHeader title={t('workBoard.detail.group', 'Group')} />
      <TextField
        accessibilityLabel={t('workBoard.detail.group', 'Group')}
        placeholder={t('workBoard.ungrouped', 'Ungrouped')}
        value={group}
        onChangeText={setGroup}
        editable={!busy}
      />
      <View style={styles.formChips}>
        {groups.map((name) => (
          <FilterChip
            key={name}
            label={name}
            active={name === group}
            disabled={busy}
            onPress={() => setGroup(group === name ? '' : name)}
          />
        ))}
      </View>
      <SectionHeader title={t('workBoard.detail.priority', 'Priority')} />
      <View style={styles.formChips}>
        {(['none', 'low', 'medium', 'high', 'urgent'] as const).map((value) => (
          <FilterChip
            key={value}
            label={workBoardPriorityLabel(value, t)}
            active={value === priority}
            disabled={busy}
            onPress={() => setPriority(value)}
          />
        ))}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.formError}>
          {error}
        </Text>
      ) : null}
    </BottomDrawer>
  )
}
