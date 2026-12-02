import { Checkbox } from '@/components/ui/checkbox'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useState, useCallback, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Action } from './work-board-actions'
import { boardRpc, type Todo } from './work-board-rpc'
function TodoRow({ todo, id, refresh }: { todo: Todo; id: string; refresh: () => Promise<void> }) {
  const t = useTranslate()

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
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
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
              try {
                await change(todo.completedAt ? 'reopen' : 'complete')
              } catch (e) {
                toast.error(String(e))
              } finally {
                setToggling(false)
              }
            }}
          />
          <div>
            <strong className={todo.completedAt ? 'line-through' : ''}>{todo.title}</strong>
            <p className="text-xs text-muted-foreground">{todo.description}</p>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Action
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
          run={async () => {
            if (window.confirm(t('workBoard.native.deleteThisTodo', 'Delete this to-do?'))) {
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
    <section className="grid gap-2">
      <h3 className="font-semibold">
        {t('workBoard.native.todos', 'To-dos ·')}
        {todos.filter((t) => t.completedAt).length}/{todos.length}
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
      <div className="flex items-center gap-2">
        <Input
          aria-label={t('workBoard.native.newTodoTitle', 'New to-do title')}
          placeholder={t('workBoard.native.newTodoTitle', 'New to-do title')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Action
          disabled={!title.trim()}
          run={async () => {
            const draft = { id, requestId, title, description: '' }
            await boardRpc('todos.changeDraft', { ...draft, action: 'save' })
            await boardRpc('todos.change', { ...draft, action: 'create' })
            await boardRpc('todos.changeDraft', { id, requestId, action: 'acknowledge' })
            setRequestId(createNonSecureContextUuid())
            setTitle('')
            await reload()
          }}
        >
          {t('workBoard.native.addTodo', 'Add to-do')}
        </Action>
      </div>
    </section>
  )
}
