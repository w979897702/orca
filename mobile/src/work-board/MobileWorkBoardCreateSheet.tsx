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
  const [title, setTitle] = useState('')
  const [group, setGroup] = useState('')
  const [priority, setPriority] = useState<MobileWorkBoardPriority>('none')
  const [description, setDescription] = useState('')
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
        onChangeText={setTitle}
        editable={!busy}
      />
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
      <SectionHeader title={t('workBoard.description', 'Description')} />
      <TextField
        multiline
        accessibilityLabel={t('workBoard.description', 'Description')}
        value={description}
        onChangeText={setDescription}
        editable={!busy}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.formError}>
          {error}
        </Text>
      ) : null}
    </BottomDrawer>
  )
}
