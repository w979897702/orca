import { errorMessage } from '../../../src/shared/errors/error-message'
import { useRef, useState } from 'react'
import { Pressable, View, Text } from 'react-native'
import { Square, SquareCheck } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { Add01Icon } from '../ui/icons/icon-set'
import { Button } from '../ui/components/Button'
import { TextField } from '../ui/components/TextField'
import { useUiStyles, useUiColors } from '../ui/theme/ui-theme'
import type { WorkTodoActions } from './use-mobile-work-todos'
import { workBoardStylesSheet } from './work-board-styles'

export function MobileWorkBoardTodos({
  id,
  actions,
  readOnly
}: {
  id: string
  actions: WorkTodoActions
  readOnly: boolean
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const colors = useUiColors()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const draft = useRef<{ title: string; requestId: string } | null>(null)
  const disabled = readOnly || busy || actions.loading || !!actions.error
  const data = actions.data
  async function save(input: Parameters<WorkTodoActions['change']>[0]) {
    if (disabled || lock.current) {
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await actions.change(input)
      if (input.action === 'create') {
        draft.current = null
        setTitle('')
      }
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function add() {
    const value = title.trim()
    if (!value || disabled) {
      return
    }
    if (draft.current?.title !== value) {
      draft.current = { title: value, requestId: randomV4Uuid() }
    }
    void save({ id, action: 'create', ...draft.current })
  }
  const label = t('workBoard.todos.title', 'To-dos')
  const addLabel = t('workBoard.todos.new', 'New to-do')
  if (data && !data.todos.length && !data.pendingCreations.length && !actions.error && !adding) {
    return readOnly ? null : (
      <View style={styles.trackHeading}>
        <Text style={styles.deliveryLabel}>{label}</Text>
        <Button
          variant="tertiary"
          size="sm"
          icon={Add01Icon}
          label={addLabel}
          onPress={() => setAdding(true)}
        />
      </View>
    )
  }
  return (
    <View style={styles.calendarCard}>
      {(readOnly ||
        actions.loading ||
        actions.error ||
        !!data?.todos.length ||
        !!data?.pendingCreations.length) && (
        <Text style={styles.deliveryLabel}>
          {label}
          {actions.loading ? '…' : ''}
        </Text>
      )}
      {data?.todos.map((todo) => {
        const checked = !!todo.completedAt
        const Mark = checked ? SquareCheck : Square
        return (
          <Pressable
            key={todo.id}
            accessibilityRole="checkbox"
            accessibilityLabel={todo.title}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            style={styles.todoRow}
            onPress={() =>
              void save({
                id,
                action: checked ? 'reopen' : 'complete',
                todoId: todo.id,
                ifRevision: todo.revision
              })
            }
          >
            <Mark size={17} color={checked ? colors.brandText : colors.mutedForeground} />
            <View style={styles.flex}>
              <Text
                style={checked ? [styles.deliveryLabel, styles.skippedStage] : styles.deliveryText}
              >
                {todo.title}
              </Text>
              {!!todo.description && <Text style={styles.summaryLine}>{todo.description}</Text>}
            </View>
          </Pressable>
        )
      })}
      {data?.pendingCreations.map((draft) => (
        <Text key={draft.requestId} style={styles.summaryLine}>
          {t('workBoard.todos.draft', 'Draft: {{title}}', { title: draft.title })}
        </Text>
      ))}
      {actions.error ? (
        <View style={styles.trackHeading}>
          <Text accessibilityRole="alert" style={[styles.formError, styles.flex]}>
            {t('workBoard.todos.failed', 'Could not load to-dos')} · {actions.error}
          </Text>
          <Button
            size="sm"
            variant="secondary"
            label={t('common.retry', 'Retry')}
            onPress={actions.retry}
          />
        </View>
      ) : null}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.formError}>
          {error}
        </Text>
      )}
      {!readOnly && data && (
        <View style={styles.todoInput}>
          <View style={styles.flex}>
            <TextField
              label={addLabel}
              value={title}
              disabled={disabled}
              onChangeText={setTitle}
              returnKeyType="done"
              onSubmitEditing={add}
            />
          </View>
          <Button
            size="compact"
            variant="secondary"
            label={t('workBoard.todos.add', 'Add')}
            disabled={disabled || !title.trim()}
            onPress={add}
          />
        </View>
      )}
    </View>
  )
}
