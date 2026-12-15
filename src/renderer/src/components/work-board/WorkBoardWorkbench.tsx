import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useFinishCheck } from './WorkBoardFinishCheck'
import { workFinishBlockers } from '../../../../shared/work-items/work-finish-blockers'
import type { SessionFocusRequest } from './use-cockpit-session'
import { trackBoardUsage, withBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { WorkBoardDocWatchBanner } from './WorkBoardDocWatchBanner'
import { WorkBoardNativeWorkspaceHost } from './WorkBoardNativeWorkspaceHost'
import { toast } from 'sonner'
import { useState, type RefCallback } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { WorkItemProperties, type WorkPatch } from './WorkItemProperties'
import { AttachedWorkResources, WorkLinkSource, useWorkLinkSource } from './WorkResourceLinks'
import { useWorkDraft, WorkDescriptionView, type WorkDescriptionDraft } from './WorkDescriptionView'
import { WorkBoardDeleteDialog } from './WorkBoardDeleteDialog'
import { Action, updateBoardItem } from './work-board-actions'
import type { BoardData } from './WorkBoardPage'
import { WorkTodos } from './WorkBoardTodos'
import {
  WorkSessions,
  newWorkSession,
  useWorkActivity,
  useSessionAgents
} from './WorkBoardCoordinator'
import { WorkItemSimulators } from './WorkItemSimulators'
import { WorkEnvironment } from './WorkBoardEnvironment'

import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { useReadWorkUnread } from './work-board-unread'
import { openWorkBoardSession, workSessionKey } from './work-board-session'
import { WorkBoardWorkbenchHeader } from './WorkBoardWorkbenchHeader'
import { WorkBoardConversationEmpty } from './WorkBoardConversationEmpty'

import { WorkBoardDeliveryTab } from './WorkBoardDeliveryTab'
import { WorkBoardSessionTabBar } from './WorkBoardSessionTabBar'
import { WorkBoardStageStrip } from './WorkBoardStageStrip'

export function WorkBoardWorkbench({
  item,
  takeFirstStageRequest,
  data,
  openSimulatorSettings,
  session,
  focusSession,
  selectSession,
  mountChat,
  primaryWorktreeId,
  focusRequest,
  consumeFocus,
  readOnly,
  detailsRef,
  nextDecision,
  otherDecisions,
  draftCache,
  refresh
}: {
  item: Item
  takeFirstStageRequest: () => boolean
  data: BoardData
  session?: WorkBoardSession
  focusSession: (id: string, key: string, target: WorkBoardSession) => void
  selectSession: (key?: string, focusChat?: boolean) => void
  primaryWorktreeId: string | null
  focusRequest?: SessionFocusRequest
  consumeFocus: (request: SessionFocusRequest) => void
  readOnly: boolean
  mountChat: RefCallback<HTMLDivElement>
  openSimulatorSettings: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
  nextDecision: () => void
  otherDecisions: number
  draftCache: React.RefObject<Map<string, WorkDescriptionDraft>>
  refresh: () => Promise<void>
}) {
  useReadWorkUnread(item, session)
  const t = useTranslate(),
    locale = useIntlLocale()
  const workspace = data.spaces.find((s) => s.id === item.workspaceId)
  const { activity, error } = useWorkActivity(item, refresh)
  const { agents, readError } = useSessionAgents(item)
  const [details, setDetails] = useState(
    !item.directDirectory && (readOnly || !item.orcaCoordinator)
  )
  const [deleting, setDeleting] = useState(false)
  const [simulatorsOpen, setSimulatorsOpen] = useState(false)
  const confirm = useConfirmationDialog()
  const [tab, setTab] = useState('overview')
  async function openWorkspace() {
    if (!session) {
      return
    }
    const worker = activity?.workers.find(
      (w) => w.sessionId === session.sessionId && w.kind === session.kind
    )
    await openWorkBoardSession({ ...session, dispatchId: worker?.dispatchId ?? session.dispatchId })
    trackBoardUsage('native')
  }
  async function onStarted(key: string) {
    await refresh()
    selectSession(key, true)
    setDetails(false)
  }
  const current = {
    ...item,
    waiting: activity?.waiting || item.waiting || !!item.display?.pendingQuestionThreadIds?.length
  }
  async function save(patch: WorkPatch) {
    await updateBoardItem(current, patch, t, refresh, data.prs, confirm)
  }
  const { draft, setDraft, editDescription, saveDraft } = useWorkDraft(item, draftCache, save)
  const linked = async () => {
    if (workspace) {
      const key = await newWorkSession(item, workspace, t)
      if (key) {
        await refresh()
        selectSession(key, true)
      }
    }
  }
  const newSessionLabel = t('workBoard.native.newLinkedSession', 'New linked session')
  const canCreate = !!workspace && !readOnly
  const blockers = workFinishBlockers(current, data.prs)
  function showDetails(next: 'overview' | 'delivery' | 'environment') {
    setTab(next)
    setDetails(true)
  }
  const { finishCheck, stageRef, summaryRef, todoRef } = useFinishCheck(
    item,
    blockers,
    showDetails,
    setDetails,
    focusSession
  )
  const linkSource = useWorkLinkSource(primaryWorktreeId, item)
  const detailsLabel = t('workBoard.native.details', 'Details')
  const content = (
    <section aria-label={item.identifier} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <WorkBoardWorkbenchHeader
        blockerCount={blockers.length}
        openDelivery={() => showDetails('delivery')}
        {...{ item, session, details, readOnly, openWorkspace, detailsRef }}
        {...{ nextDecision, otherDecisions }}
        prs={data.prs}
        toggleDetails={() => setDetails(!details)}
        onStartCoordinator={primaryWorktreeId && !item.orcaCoordinator ? onStarted : undefined}
        confirmDone={() => save({ status: 'done' })}
        onDelete={() => setDeleting(true)}
      />
      <WorkBoardDocWatchBanner refresh={refresh} item={item} workspace={workspace} />
      {!item.directDirectory && (
        <WorkBoardStageStrip
          key={item.workflowPreset}
          {...{ finishCheck, stageRef, item, takeFirstStageRequest, workspace, refresh }}
          codexSessions={(item.orcaSessions ?? []).filter((s) => {
            const key = workSessionKey(s)
            const agent =
              agents.find((a) => a.key === key)?.agent ??
              activity?.workers.find((w) => w.sessionId === s.sessionId && w.kind === s.kind)?.agent
            return key !== item.orcaCoordinator && agent === 'codex'
          })}
          openDetails={(nextTab, action) => {
            if (action === 'simulators') {
              setSimulatorsOpen(true)
            }
            if (action === 'description') {
              editDescription()
            }

            showDetails(nextTab)
          }}
          selectChat={(key) => {
            selectSession(key, true)
            setDetails(false)
          }}
        />
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <main
          className={details ? 'min-h-0 min-w-0 flex-1 max-md:hidden' : 'min-h-0 min-w-0 flex-1'}
        >
          {primaryWorktreeId ? (
            <WorkBoardNativeWorkspaceHost
              key={primaryWorktreeId}
              worktreeId={primaryWorktreeId}
              workspacePath={workspace?.workspacePath}
              {...{ session, focusRequest, consumeFocus }}
            />
          ) : (
            <WorkBoardSessionTabBar
              {...{ item, session, agents, activity, readOnly }}
              showCoordinatorPlaceholder={
                !item.directDirectory && !item.orcaCoordinator && !readOnly
              }
              selectSession={selectSession}
              refresh={refresh}
              createSession={canCreate ? linked : undefined}
            >
              {session?.kind === 'chat' ? (
                <div ref={mountChat} className="h-full" />
              ) : (
                <WorkBoardConversationEmpty
                  {...{ item, session, readOnly, readError, openWorkspace, onStarted }}
                  choices={agents}
                />
              )}
            </WorkBoardSessionTabBar>
          )}
        </main>
        <aside
          aria-label={detailsLabel}
          hidden={!details}
          className="scrollbar-sleek w-[clamp(360px,30vw,420px)] shrink-0 overflow-y-auto border-l bg-card p-4 text-card-foreground [overflow-wrap:anywhere] max-md:absolute max-md:inset-0 max-md:z-10 max-md:w-full max-md:border-l-0"
        >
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
            {draft && !readOnly ? (
              <Input
                aria-label={t('workBoard.native.title', 'Title')}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            ) : null}
            <fieldset disabled={readOnly} className="min-w-0">
              <WorkItemProperties {...{ item, save }}>
                <WorkItemSimulators
                  item={item}
                  space={workspace}
                  open={simulatorsOpen}
                  setOpen={setSimulatorsOpen}
                  settings={data.settings}
                  openSettings={openSimulatorSettings}
                  refresh={refresh}
                />
              </WorkItemProperties>
            </fieldset>
          </header>
          <Tabs value={tab} onValueChange={withBoardUsage('tab', setTab)} className="mt-5">
            <div className="mb-3 border-b">
              <TabsList variant="line" className="max-w-full flex-wrap h-auto">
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
                  ],
                  ['delivery', t('workBoard.delivery.title', 'Delivery sheet')]
                ].map(([key, label, count]) => (
                  <TabsTrigger key={key} value={String(key)} className="min-w-0">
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
                    {draft && !readOnly ? (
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
                      !readOnly && (
                        <Button size="xs" variant="ghost" onClick={editDescription}>
                          {t('workBoard.native.editDescription', 'Edit description')}
                        </Button>
                      )
                    )}
                  </header>
                  <AttachedWorkResources
                    description={item.description}
                    resources={workspace?.resources}
                  />
                  {draft && !readOnly ? (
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
                <fieldset disabled={readOnly}>
                  <WorkBoardDocWatchBanner controls {...{ item, workspace, refresh }} />
                  <div ref={todoRef}>
                    <WorkTodos id={item.id} refresh={refresh} />
                  </div>
                </fieldset>
              </div>
            </TabsContent>
            <TabsContent value="sessions">
              <WorkSessions
                item={current}
                select={(s) => {
                  if (primaryWorktreeId && s.worktreeId !== primaryWorktreeId) {
                    void openWorkBoardSession(s).catch((error) => toast.error(String(error)))
                    return
                  }
                  selectSession(workSessionKey(s))
                  setDetails(false)
                }}
                agents={agents}
                activity={activity}
                error={error || readError}
                create={
                  <Action size="xs" variant="ghost" disabled={!canCreate} run={linked}>
                    <Plus />
                    {newSessionLabel}
                  </Action>
                }
              />
            </TabsContent>
            <TabsContent value="delivery">
              <WorkBoardDeliveryTab
                {...{ finishCheck, summaryRef, item, workspace, refresh }}
                updateStatus={(status) => save({ status })}
                runDataReview={async () => {
                  const { session } = await boardRpc('runDataReview', { workId: item.id })
                  await refresh()
                  setDetails(false)
                  selectSession(workSessionKey(session), true)
                }}
                prs={data.prs}
              />
            </TabsContent>
            <TabsContent value="environment">
              <fieldset disabled={readOnly} className="min-w-0">
                <WorkEnvironment item={item} workspace={workspace} data={data} refresh={refresh} />
              </fieldset>
              {(item.contextSyncWarning || workspace?.agentsError) && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {item.contextSyncWarning || workspace?.agentsError}
                </p>
              )}
            </TabsContent>
          </Tabs>
        </aside>
      </div>
      {deleting && (
        <WorkBoardDeleteDialog
          item={item}
          close={() => {
            setDeleting(false)
            void refresh()
          }}
          refresh={refresh}
          cancel={() => setDeleting(false)}
        />
      )}
    </section>
  )
  return <WorkLinkSource.Provider value={linkSource}>{content}</WorkLinkSource.Provider>
}
