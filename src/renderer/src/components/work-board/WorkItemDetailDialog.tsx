import { useState, useEffect } from 'react'
import { ArrowLeft, MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { boardRpc, type Item } from './work-board-rpc'
import { WorkItemProperties, type WorkPatch } from './WorkItemProperties'
import { WorkDescriptionView } from './WorkDescriptionView'
import { WorkBoardDeleteDialog } from './WorkBoardDeleteDialog'
import { Action } from './work-board-actions'
import type { BoardData } from './WorkBoardPage'
import { WorkTodos } from './WorkBoardTodos'
import { WorkSessions, Coordinator, newWorkSession, useWorkActivity } from './WorkBoardCoordinator'
import { WorkItemSimulators } from './WorkItemSimulators'
import { WorkEnvironment } from './WorkBoardEnvironment'

export function WorkItemDetailDialog({
  item,
  data,
  openSimulatorSettings,
  close,
  refresh
}: {
  item: Item
  data: BoardData
  openSimulatorSettings: () => void
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate(),
    locale = useIntlLocale()
  const workspace = data.spaces.find((s) => s.id === item.workspaceId)
  const { activity, error } = useWorkActivity(item, refresh)
  const [deleting, setDeleting] = useState(false)
  const [draft, setDraft] = useState<{
    title: string
    description: string
    original: Pick<Item, 'title' | 'description'>
  } | null>(null)
  const [tab, setTab] = useState('overview')
  const dirty =
    !!draft &&
    (draft.title !== draft.original.title || draft.description !== draft.original.description)
  const canLeave = () =>
    !dirty || window.confirm(t('workBoard.native.discard', 'Discard unsaved changes?'))
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing &&
        !document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]') &&
        (!dirty || window.confirm(t('workBoard.native.discard', 'Discard unsaved changes?')))
      ) {
        close()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [dirty, close, t])
  async function save(patch: WorkPatch) {
    let confirmedTodoIds: string[] | undefined
    if (patch.status === 'done' && item.status !== 'done') {
      const { todos, pendingCreations } = await boardRpc('todos.list', { id: item.id })
      confirmedTodoIds = [
        ...todos.filter((todo) => !todo.completedAt).map((todo) => `${todo.id}:${todo.revision}`),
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
    await boardRpc('update', { id: item.id, ifVersion: item.version, ...patch, confirmedTodoIds })
    await refresh()
  }
  async function saveDraft() {
    if (!draft) {
      return
    }
    if (item.title !== draft.original.title || item.description !== draft.original.description) {
      throw new Error(
        t(
          'workBoard.native.editConflict',
          'The title or description has changed. Reopen the editor to use the latest version.'
        )
      )
    }
    await save({ title: draft.title, description: draft.description })
    setDraft(null)
  }
  const linked = async () => {
    if (workspace) {
      await newWorkSession(item, workspace, t)
    }
  }
  const newSessionLabel = t('workBoard.native.newLinkedSession', 'New linked session')
  const canCreate = !!workspace && !workspace.archivedAt
  const status = item.display?.status ?? item.status
  const current = {
    ...item,
    waiting: activity?.waiting || item.waiting || !!item.display?.pendingQuestionThreadIds?.length
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-5">
        <Button
          size="sm"
          variant="ghost"
          className="mr-auto"
          onClick={() => {
            if (canLeave()) {
              close()
            }
          }}
        >
          <ArrowLeft />
          {t('workBoard.native.board', 'Board')}
        </Button>
        {dirty && (
          <Action variant="secondary" size="toolbar" disabled={!draft.title.trim()} run={saveDraft}>
            {t('workBoard.native.saveChanges', 'Save changes')}
          </Action>
        )}
        {['in_review', 'pending'].includes(status) && (
          <Action variant="secondary" size="toolbar" run={() => save({ status: 'done' })}>
            {t('workBoard.native.confirmDone', 'Confirm completion')}
          </Action>
        )}
        <Coordinator item={current} refresh={refresh} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('workBoard.native.more', 'More actions')}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={!canCreate}
              onSelect={() => {
                void linked().catch((e) => toast.error(String(e)))
              }}
            >
              {newSessionLabel}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
              {t('workBoard.native.deleteWork', 'Delete Work')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="scrollbar-sleek min-h-0 min-w-0 flex-1 overflow-y-auto">
        <main className="mx-auto w-full max-w-[820px] px-7 py-7 [overflow-wrap:anywhere]">
          <header className="grid min-w-0 gap-2.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-mono">{item.identifier}</span>
              {item.updatedAt && (
                <span>
                  ·{' '}
                  {t('workBoard.native.updated', 'Updated {{date}}', {
                    date: new Date(item.updatedAt).toLocaleString(locale, {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })
                  })}
                </span>
              )}
            </div>
            {draft ? (
              <Input
                aria-label={t('workBoard.native.title', 'Title')}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            ) : (
              <h1 className="text-2xl font-semibold tracking-tight">{item.title}</h1>
            )}
            <WorkItemProperties item={item} data={data} save={save}>
              <WorkItemSimulators
                item={item}
                space={workspace}
                settings={data.settings}
                openSettings={openSimulatorSettings}
                refresh={refresh}
              />
            </WorkItemProperties>
          </header>
          <Tabs value={tab} onValueChange={setTab} className="mt-5">
            <div className="mb-3 border-b">
              <TabsList variant="line">
                {[
                  ['overview', t('workBoard.native.overview', 'Overview')],
                  [
                    'sessions',
                    t('workBoard.native.sessions', 'Sessions'),
                    item.orcaSessions?.length ?? 0
                  ],
                  [
                    'environment',
                    t('workBoard.native.environment', 'Environment'),
                    t('workBoard.native.repoChip', '{{count}} repos', {
                      count: workspace?.repositories.length ?? 0
                    })
                  ]
                ].map(([key, label, count]) => (
                  <TabsTrigger key={key} value={String(key)} className="mr-3 flex-none">
                    {label}
                    {count !== undefined && (
                      <span className="rounded-full bg-muted px-1.5 text-2xs font-normal text-muted-foreground">
                        {count}
                      </span>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="overview" className="min-w-0">
              <div className="space-y-6">
                <section>
                  <header className="mb-1 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-muted-foreground">
                      {t('workBoard.native.requirements', 'Requirements and linked documents')}
                    </h2>
                    {draft ? (
                      <div className="flex gap-1">
                        <Button size="xs" variant="ghost" onClick={() => setDraft(null)}>
                          {t('workBoard.native.cancelDialog', 'Cancel')}
                        </Button>
                        <Action
                          size="xs"
                          variant="secondary"
                          disabled={!draft.title.trim()}
                          run={saveDraft}
                        >
                          {t('workBoard.native.save', 'Save')}
                        </Action>
                      </div>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() =>
                          setDraft({
                            title: item.title,
                            description: item.description,
                            original: { title: item.title, description: item.description }
                          })
                        }
                      >
                        {t('workBoard.native.editDescription', 'Edit description')}
                      </Button>
                    )}
                  </header>
                  {draft ? (
                    <Textarea
                      aria-label={t('workBoard.native.description', 'Description')}
                      className="min-h-40"
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  ) : (
                    <WorkDescriptionView description={item.description} />
                  )}
                </section>
                <WorkTodos id={item.id} refresh={refresh} />
              </div>
            </TabsContent>
            <TabsContent value="sessions">
              <WorkSessions
                item={current}
                refresh={refresh}
                activity={activity}
                error={error}
                create={
                  <Action size="xs" variant="ghost" disabled={!canCreate} run={linked}>
                    <Plus />
                    {newSessionLabel}
                  </Action>
                }
              />
            </TabsContent>
            <TabsContent value="environment">
              <WorkEnvironment item={item} workspace={workspace} data={data} refresh={refresh} />
              {(item.contextSyncWarning || workspace?.agentsError) && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {item.contextSyncWarning || workspace?.agentsError}
                </p>
              )}
            </TabsContent>
          </Tabs>
        </main>
      </div>
      {deleting && (
        <WorkBoardDeleteDialog
          item={item}
          close={close}
          refresh={refresh}
          cancel={() => setDeleting(false)}
        />
      )}
    </div>
  )
}
