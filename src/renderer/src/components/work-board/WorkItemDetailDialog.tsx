import { DialogFooter } from '@/components/ui/dialog'
import { WorkBoardDeleteDialog } from './WorkBoardDeleteDialog'
import { WorkTodos } from './WorkBoardTodos'
import type { ReactNode } from 'react'
import { ArrowLeft, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import { useBoardLabels } from './work-board-labels'
import { useState, useCallback, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { Action, BoardDialog, FieldSelect } from './work-board-actions'
import { boardRpc, type Item } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'
import { WorkSessions, Coordinator, NewWorkSession, useWorkActivity } from './WorkBoardCoordinator'
import { WorkItemSimulators } from './WorkItemSimulators'
import { WorkEnvironment } from './WorkBoardEnvironment'

type DialogProps = { close: () => void; refresh: () => Promise<void> }
function ItemFields({
  item,
  simulators,
  onSave,
  initialGroup,
  initialStatus,
  close,
  sessions,
  controls,
  todos,
  environment,
  removal
}: {
  initialStatus?: Item['status']
  initialGroup?: string | null
  close?: () => void
  controls?: ReactNode
  sessions?: ReactNode
  todos?: ReactNode
  environment?: ReactNode
  removal?: ReactNode
  item?: Item
  simulators?: ReactNode
  onSave: () => Promise<void>
}) {
  const t = useTranslate()

  const { priorities, statuses } = useBoardLabels()
  const [initial] = useState(item)
  const [title, setTitle] = useState(item?.title ?? ''),
    [description, setDesc] = useState(item?.description ?? ''),
    [group, setGroup] = useState(item?.groupName ?? initialGroup ?? ''),
    [priority, setPriority] = useState<Item['priority']>(item?.priority ?? 'none'),
    [status, setStatus] = useState<Item['status']>(item?.status ?? initialStatus ?? 'todo'),
    [assignee, setAssignee] = useState<Item['assignee']>(item?.assignee ?? 'user')
  const [editing, setEditing] = useState(!item)
  const dirty =
    !!initial &&
    (title !== initial.title ||
      description !== initial.description ||
      group !== (initial.groupName ?? '') ||
      priority !== initial.priority ||
      status !== initial.status ||
      assignee !== initial.assignee)
  const back = useCallback(() => {
    if (!dirty || window.confirm(t('workBoard.native.discard', 'Discard unsaved changes?'))) {
      close?.()
    }
  }, [dirty, close, t])
  useEffect(() => {
    if (!item) {
      return
    }
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('[role="dialog"],[role="listbox"]')
      ) {
        back()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [back, item])
  const save = async (nextStatus = status) => {
    if (initial) {
      let confirmedTodoIds: string[] | undefined
      if (nextStatus === 'done' && initial.status !== 'done') {
        const { todos, pendingCreations } = await boardRpc('todos.list', { id: initial.id })
        const pending = todos.filter((t) => !t.completedAt)
        confirmedTodoIds = [
          ...pending.map((t) => `${t.id}:${t.revision}`),
          ...pendingCreations.map((p) => `draft:${p.requestId}`)
        ]
        if (
          confirmedTodoIds.length &&
          !window.confirm(
            t(
              'workBoard.native.thereAreValue0OpenTodosOrDraftsCompleteThisWork',
              'There are {{value0}} open to-dos or drafts. Complete this Work?',
              { value0: confirmedTodoIds.length }
            )
          )
        ) {
          return
        }
      }
      await boardRpc('update', {
        id: initial.id,
        ifVersion: initial.version,
        title,
        description,
        groupName: group.trim() || null,
        priority,
        status: nextStatus,
        assignee,
        confirmedTodoIds
      })
    } else {
      await boardRpc('create', {
        status,
        assignee,
        title,
        description,
        group: group.trim() || null,
        priority
      })
    }
    await onSave()
  }
  const properties = (
    <div
      className={
        item
          ? 'grid gap-2 [&>label]:grid [&>label]:grid-cols-[4rem_1fr] [&>label]:items-center [&>label]:text-xs'
          : 'grid grid-cols-2 gap-3 sm:grid-cols-4 [&>label]:grid [&>label]:gap-1 [&>label]:text-sm'
      }
    >
      <FieldSelect
        label={t('workBoard.native.status', 'Status')}
        value={status}
        options={statuses}
        change={setStatus}
      />
      <FieldSelect
        label={t('workBoard.native.priority', 'Priority')}
        value={priority}
        options={priorities}
        change={setPriority}
      />
      <FieldSelect
        label={t('workBoard.native.assignee', 'Assignee')}
        value={assignee}
        options={{ user: t('workBoard.native.user', 'User'), agent: 'Agent' }}
        change={setAssignee}
      />
      <label>
        {t('workBoard.native.group', 'Group')}
        <Input value={group} onChange={(e) => setGroup(e.target.value)} />
      </label>
    </div>
  )
  const content = (
    <div className="grid gap-3">
      {editing ? (
        <>
          {!item && (
            <span className="text-sm font-medium">{t('workBoard.native.title', 'Title')}</span>
          )}
          <Input
            aria-label={t('workBoard.native.title', 'Title')}
            placeholder={t('workBoard.native.title', 'Title')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          {!item && (
            <span className="text-sm font-medium">
              {t('workBoard.native.description', 'Description')}{' '}
              <small className="text-muted-foreground">
                {t('workBoard.native.optionalMarkdown', 'Optional · Markdown supported')}
              </small>
            </span>
          )}
          <Textarea
            aria-label={t('workBoard.native.description', 'Description')}
            placeholder={t('workBoard.native.description', 'Description')}
            className="min-h-32"
            value={description}
            onChange={(e) => setDesc(e.target.value)}
          />
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="whitespace-pre-wrap text-sm leading-6">{description || '—'}</p>
        </>
      )}
      {item && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => setEditing(!editing)}
        >
          <Pencil />
          {editing ? t('workBoard.native.read', 'Read') : t('workBoard.native.edit', 'Edit')}
        </Button>
      )}
    </div>
  )
  if (!item) {
    return (
      <section className="flex min-h-0 flex-col">
        <div className="min-h-0 space-y-4 scrollbar-sleek overflow-y-auto px-6 py-4">
          {content}
          {properties}
          <p className="text-xs text-muted-foreground">
            {t('workBoard.native.createHint', 'You can link a workspace after creating this Work.')}
          </p>
        </div>
        <DialogFooter variant="bar" className="shrink-0">
          <Button variant="outline" onClick={close}>
            {t('workBoard.native.cancelDialog', 'Cancel')}
          </Button>
          <Action variant="default" disabled={!title.trim()} run={() => save()}>
            {t('workBoard.native.createWork', 'Create Work')}
          </Action>
        </DialogFooter>
      </section>
    )
  }
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 overflow-auto">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b bg-background px-5 py-2">
        <Button size="sm" variant="ghost" onClick={back}>
          <ArrowLeft />
          {t('workBoard.native.back', 'Back to board')}
        </Button>
        <span className="font-mono text-xs">{item.identifier}</span>
        <Badge variant="secondary">{statuses[item.display?.status ?? item.status]}</Badge>
        {dirty && (
          <div className="ml-auto">
            <Action variant="default" disabled={!title.trim()} run={() => save()}>
              {t('workBoard.native.saveChanges', 'Save changes')}
            </Action>
          </div>
        )}
      </header>
      <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <main className="grid min-w-0 content-start gap-6">
          <div className="flex flex-wrap items-start gap-2">
            {['pending', 'in_review'].includes(item.display?.status ?? item.status) && (
              <Action variant="default" disabled={!title.trim()} run={() => save('done')}>
                {t('workBoard.native.confirmDone', 'Confirm completion')}
              </Action>
            )}
            {controls}
          </div>
          {content}
          <div className="border-t pt-5">{todos}</div>
        </main>
        <aside className="grid min-w-0 content-start gap-5 rounded-xl bg-muted/35 p-4 text-sm">
          {properties}
          {simulators}
          <section className="grid gap-2 border-t pt-4">
            <h2 className="font-semibold">{t('workBoard.native.context', 'Workspace context')}</h2>
            <p className="text-xs leading-5 text-muted-foreground">
              {item.contextSyncWarning ||
                (item.workspaceBinding === 'exclusive'
                  ? t(
                      'workBoard.native.boundContext',
                      'The workspace AGENTS.md links to the requirements and resources for this work.'
                    )
                  : t(
                      'workBoard.native.unboundContext',
                      'Preparing a dedicated workspace creates its AGENTS.md.'
                    ))}
            </p>
          </section>
          {environment}
          {sessions}
          {removal}
        </aside>
      </div>
    </div>
  )
}
export function WorkBoardCreateDialog({
  close,
  refresh,
  initialGroup,
  initialStatus
}: DialogProps & { initialStatus?: Item['status']; initialGroup?: string | null }) {
  const t = useTranslate()

  return (
    <BoardDialog
      flush
      width="create"
      title={t('workBoard.native.newWork', 'New Work')}
      description={t(
        'workBoard.native.createHelp',
        'Describe the outcome. You can fill in the details later.'
      )}
      close={close}
    >
      <ItemFields
        close={close}
        initialGroup={initialGroup}
        initialStatus={initialStatus}
        onSave={async () => {
          close()
          await refresh()
        }}
      />
    </BoardDialog>
  )
}
export function WorkItemDetailDialog({
  item,
  data,
  openSimulatorSettings,
  close,
  refresh
}: DialogProps & { data: BoardData; item: Item; openSimulatorSettings: () => void }) {
  const t = useTranslate()

  const workspace = data.spaces.find((s) => s.id === item.workspaceId)
  const { activity, error } = useWorkActivity(item, refresh)
  const [editKey, setEditKey] = useState(0)
  return (
    <ItemFields
      key={editKey}
      item={item}
      simulators={
        workspace && (
          <WorkItemSimulators
            key={JSON.stringify([
              workspace.id,
              workspace.archivedAt,
              workspace.androidSimulator,
              workspace.iosSimulator,
              data.settings.simulators
            ])}
            space={workspace}
            choices={data.settings.simulators}
            shared={item.workspaceBinding === 'legacy-shared'}
            openSettings={openSimulatorSettings}
            refresh={refresh}
          />
        )
      }
      onSave={async () => {
        await refresh()
        setEditKey((k) => k + 1)
        toast.success(t('workBoard.native.propertiesSaved', 'Properties saved'))
      }}
      close={close}
      todos={<WorkTodos id={item.id} refresh={refresh} />}
      controls={
        <>
          <Coordinator
            item={{ ...item, waiting: activity?.waiting ?? item.waiting }}
            refresh={refresh}
          />
          <NewWorkSession item={item} workspace={workspace} />
        </>
      }
      sessions={<WorkSessions item={item} activity={activity} error={error} />}
      environment={
        <WorkEnvironment item={item} workspace={workspace} data={data} refresh={refresh} />
      }
      removal={<WorkBoardDeleteDialog item={item} close={close} refresh={refresh} />}
    />
  )
}
