import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Checkbox } from '@/components/ui/checkbox'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useState, useCallback, useEffect, useRef } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { withBoardActionCleanup, Action } from './work-board-actions'
import { boardRpc, type Todo } from './work-board-rpc'
function TodoRow({ todo, id, refresh }: { todo: Todo; id: string; refresh: () => Promise<void> }) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()

  const [toggling, setToggling] = useState(false)
  const [editing, setEdit] = useState(false),
    [title, setTitle] = useState(todo.title),
    [description, setDesc] = useState(todo.description)
  const change = async (action: 'update' | 'complete' | 'reopen' | 'delete') => {
    await boardRpc('todos.change', {
      id,
      todoId: todo.id,
      ifRevision: todo.revision,
      action,
      ...(action === 'update' ? { title, description } : {})
    })
    setEdit(false)
    await refresh()
  }
  return (
    <div className="group flex flex-wrap items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-accent">
      {editing ? (
        <>
          <Input
            aria-label={t('workBoard.native.todoTitle', 'To-do title')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            aria-label={t('workBoard.native.todoDescription', 'To-do description')}
            value={description}
            onChange={(e) => setDesc(e.target.value)}
          />
        </>
      ) : (
        <div className="flex min-w-0 items-center gap-2">
          <Checkbox
            checked={!!todo.completedAt}
            disabled={toggling}
            aria-label={
              todo.completedAt
                ? t('workBoard.native.reopen', 'Reopen')
                : t('workBoard.native.complete', 'Complete')
            }
            onCheckedChange={async () => {
              setToggling(true)
              await withBoardActionCleanup(
                async () => {
                  try {
                    await change(todo.completedAt ? 'reopen' : 'complete')
                  } catch (e) {
                    toast.error(String(e))
                  }
                },
                async () => {
                  setToggling(false)
                }
              )
            }}
          />
          <div>
            <span className={todo.completedAt ? 'text-muted-foreground line-through' : 'text-sm'}>
              {todo.title}
            </span>
            <p className="text-xs text-muted-foreground">{todo.description}</p>
          </div>
        </div>
      )}
      <div
        className={
          editing
            ? 'flex gap-1'
            : 'ml-auto flex gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        }
      >
        <Action
          size="xs"
          variant="ghost"
          run={async () => {
            if (editing) {
              await change('update')
            } else {
              setEdit(true)
            }
          }}
        >
          {editing ? t('workBoard.native.save', 'Save') : t('workBoard.native.edit', 'Edit')}
        </Action>
        <Action
          size="xs"
          variant="ghost"
          run={async () => {
            if (
              await confirm({
                title: t('workBoard.native.deleteThisTodo', 'Delete this to-do?'),
                description: todo.title,
                confirmLabel: t('workBoard.native.delete', 'Delete'),
                confirmVariant: 'destructive',
                ignoresOpeningGesture: true
              })
            ) {
              await change('delete')
            }
          }}
        >
          {t('workBoard.native.delete', 'Delete')}
        </Action>
      </div>
    </div>
  )
}
export function WorkTodos({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const t = useTranslate()

  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [requestId, setRequestId] = useState(createNonSecureContextUuid)
  const [todos, setTodos] = useState<Todo[]>([]),
    [title, setTitle] = useState(''),
    [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setTodos((await boardRpc('todos.list', { id })).todos)
      setError('')
    } catch (e) {
      setError(String(e))
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])
  const reload = async () => {
    await load()
    await refresh()
  }
  return (
    <section className="grid gap-1">
      <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
        {t('workBoard.native.todoHeading', 'To-dos')}
        {todos.length > 0 && ` · ${todos.filter((t) => t.completedAt).length} / ${todos.length}`}
      </h3>
      {error && (
        <p role="alert">
          {error}
          <Action run={load}>{t('workBoard.native.retry', 'Retry')}</Action>
        </p>
      )}
      {todos.map((t) => (
        <TodoRow key={`${t.id}:${t.revision}`} id={id} todo={t} refresh={reload} />
      ))}
      <form
        onSubmit={async (event) => {
          event.preventDefault()
          if (savingRef.current || !title.trim()) {
            return
          }
          savingRef.current = true
          setSaving(true)
          try {
            const draft = { id, requestId, title, description: '' }
            await boardRpc('todos.changeDraft', { ...draft, action: 'save' })
            await boardRpc('todos.change', { ...draft, action: 'create' })
            await boardRpc('todos.changeDraft', { id, requestId, action: 'acknowledge' })
            setRequestId(createNonSecureContextUuid())
            setTitle('')
            await reload()
          } catch (e) {
            toast.error(String(e))
          }
          savingRef.current = false
          setSaving(false)
        }}
      >
        <Input
          disabled={saving}
          surface="embedded"
          density="row"
          className="h-8"
          aria-label={t('workBoard.native.newTodoTitle', 'New to-do title')}
          placeholder={t('workBoard.native.addTodoInline', '＋ Add a to-do, press Enter to save…')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) {
              e.preventDefault()
            }
          }}
        />
      </form>
    </section>
  )
}
