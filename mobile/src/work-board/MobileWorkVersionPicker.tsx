import { errorMessage } from '../../../src/shared/errors/error-message'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import {
  parseWorkVersionInput,
  releaseCalendarDay,
  workVersionLabel,
  type ReleaseVersionEntry
} from '../../../src/shared/work-items/release-calendar'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { Button } from '../ui/components/Button'
import { Text } from '../ui/components/Text'
import { TextField } from '../ui/components/TextField'
import { useUiStyles } from '../ui/theme/ui-theme'
import { versionLabel } from './mobile-cockpit'
import { BoardPill } from './WorkBoardControls'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardItem, MobileWorkBoardProps } from './work-board-model'

export function MobileWorkVersionPicker({
  options,
  value,
  disabled,
  change,
  select = change
}: {
  options: ReleaseVersionEntry[]
  value: string
  disabled: boolean
  change: (value: string) => void
  select?: (value: string) => void
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const today = releaseCalendarDay()
  const selected = parseWorkVersionInput(value, options)
  return (
    <>
      <TextField
        label={t('workBoard.calendar.version', 'Version')}
        placeholder={t('workBoard.versionPicker.custom', 'New version')}
        value={value}
        onChangeText={change}
        disabled={disabled}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.groupStrip}
      >
        <BoardPill
          compact
          onCard
          label={t('workBoard.versionPicker.none', 'No version')}
          selected={selected === null}
          disabled={disabled}
          onPress={() => select('')}
        />
        {options.map((entry) => (
          <BoardPill
            compact
            onCard
            key={entry.version}
            label={versionLabel(entry, today, t)}
            selected={entry.label === selected}
            disabled={disabled}
            onPress={() => select(entry.label)}
          />
        ))}
      </ScrollView>
    </>
  )
}

export function MobileWorkVersionEditor({
  item,
  options,
  actions
}: {
  item: MobileWorkBoardItem
  options: ReleaseVersionEntry[]
  actions?: MobileWorkBoardProps['workflowActions']
}) {
  const styles = useUiStyles(workBoardStylesSheet)
  const t = useMobileTranslation()
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = workVersionLabel(item.group, options)
  if (
    !actions ||
    !item.version ||
    item.stageContext?.archived ||
    item.status === 'done' ||
    item.status === 'canceled'
  ) {
    return (
      <View style={styles.cardTop}>
        <Text variant="footnote" tone="mutedForeground">
          {t('workBoard.calendar.version', 'Version')}
        </Text>
        <Text variant="subhead">{current ?? t('workBoard.versionPicker.none', 'No version')}</Text>
      </View>
    )
  }
  async function save(value: string) {
    if (busy || !actions || !item.version) {
      return
    }
    const groupName = parseWorkVersionInput(value, options)
    if (groupName === undefined) {
      setError(t('workBoard.versionPicker.invalid', 'Enter a version such as 2.4.0 or 240.'))
      return
    }
    setBusy(true)
    setError('')
    try {
      if (groupName !== item.group) {
        const result = await actions.update(item.id, item.version, { groupName })
        if (result.contextSyncWarning) {
          setError(result.contextSyncWarning)
        }
      }
      setDraft(undefined)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <MobileWorkVersionPicker
        options={options}
        value={draft ?? current ?? ''}
        change={(v) => {
          setDraft(v)
          setError('')
        }}
        select={(v) => void save(v)}
        disabled={busy}
      />
      {error && (
        <Text accessibilityRole="alert" style={styles.formError}>
          {error}
        </Text>
      )}
      {draft !== undefined && (
        <Button
          size="compact"
          variant="secondary"
          disabled={busy}
          label={t('common.save', 'Save')}
          onPress={() => void save(draft)}
        />
      )}
    </>
  )
}
