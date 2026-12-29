import { withWorkWorkers } from './work-board-activity'
import { WorkUpdated } from '@/work-first/WorkUpdated'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { useFinishCheck } from './WorkBoardFinishCheck'
import { workFinishBlockers } from '../../../../shared/work-items/work-finish-blockers'
import type { SessionFocusRequest } from './use-cockpit-session'
import { trackBoardUsage, withBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { WorkBoardDocWatchBanner } from './WorkBoardDocWatchBanner'
import { WorkBoardNativeWorkspaceHost } from './WorkBoardNativeWorkspaceHost'
import { useDisplayedWorkspace } from '@/work-first/workspace-presentation'
import type { WorkLocation } from '@/work-first/work-tab-memory'
import { useState, type RefCallback } from 'react'
import { Plus, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { WorkDescriptionDialog } from './WorkDescriptionDialog'
import { WorkFacts, WorkInspectorNav } from '@/work-first/WorkInspector'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { WorkItemProperties, type WorkPatch } from './WorkItemProperties'
import { AttachedWorkResources, WorkLinkSource, useWorkLinkSource } from './WorkResourceLinks'
import { WorkDescriptionView, type WorkDescriptionDraft } from './WorkDescriptionView'
import { WorkBoardDeleteDialog } from './WorkBoardDeleteDialog'
import {
  Action,
  reportWorkError,
  updateBoardItem,
  withBoardActionCleanup
} from './work-board-actions'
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
import { createPortal } from 'react-dom'
import { WorkHeader } from '@/work-first/WorkHeader'
import { WorkScrollArea } from '@/work-first/WorkScrollArea'
import { WorkDrawer } from '@/work-first/WorkDrawer'
import { useWorkDrawer } from '@/work-first/use-work-drawer'
import { WorkBoardConversationEmpty } from './WorkBoardConversationEmpty'

import { WorkBoardDeliveryTab } from './WorkBoardDeliveryTab'
import { WorkBoardSessionTabBar } from './WorkBoardSessionTabBar'
import { useWorkStageActions } from './use-work-stage-actions'
import { WorkBoardStageStrip } from './WorkBoardStageStrip'

export function WorkBoardWorkbench({
  header,
  item,
  startFirst,
  takeFirstStageRequest,
  data,
  openSimulatorSettings,
  session,
  focusSession,
  focusLocation,
  selectSession,
  mountChat,
  primaryWorktreeId,
  focusRequest,
  consumeFocus,
  readOnly,
  detailsRef,
  draftCache,
  refresh
}: {
  header: HTMLDivElement | null
  item: Item
  startFirst: boolean
  takeFirstStageRequest: () => boolean
  data: BoardData
  session?: WorkBoardSession
  focusSession: (id: string, key: string, target: WorkBoardSession, location?: WorkLocation) => void
  focusLocation: (location: WorkLocation) => void
  selectSession: (key?: string, focusChat?: boolean) => void
  primaryWorktreeId: string | null
  focusRequest?: SessionFocusRequest
  consumeFocus: (request: SessionFocusRequest) => void
  readOnly: boolean
  mountChat: RefCallback<HTMLDivElement>
  openSimulatorSettings: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
  draftCache: React.RefObject<Map<string, WorkDescriptionDraft>>
  refresh: () => Promise<void>
}) {
  useReadWorkUnread(item, session)
  const t = useTranslate()
  const workspace = data.spaces.find((s) => s.id === item.workspaceId)
  const { activity, error } = useWorkActivity(item, refresh)
  const { agents, readError } = useSessionAgents(item)
  const drawer = useWorkDrawer(item, startFirst)
  const { details, setDetails, showDetails, showStage, tab, setTab } = drawer
  function selectChat(key: string) {
    selectSession(key, true)
    setDetails(false)
  }
  const stageActions = useWorkStageActions(item, readOnly, refresh, selectChat)
  const [deleting, setDeleting] = useState(false)
  const [simulatorsOpen, setSimulatorsOpen] = useState(false)
  const confirm = useConfirmationDialog()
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
    selectChat(key)
  }
  const current = {
    ...item,
    orcaSessions: withWorkWorkers(item.orcaSessions, activity),
    waiting: activity?.waiting || item.waiting || !!item.display?.pendingQuestionThreadIds?.length
  }
  async function save(patch: WorkPatch) {
    await updateBoardItem(current, patch, t, refresh, data.prs, confirm)
  }
  const [reopenState, setReopenState] = useState<'idle' | 'pending' | 'loading'>('idle')
  async function reopen() {
    setReopenState('pending')
    const timer = setTimeout(() => setReopenState('loading'), 200)
    await withBoardActionCleanup(
      () => save({ status: 'in_review' }).catch(reportWorkError),
      () => {
        clearTimeout(timer)
        setReopenState('idle')
      }
    )
  }
  const closed = item.status === 'done' || item.status === 'canceled'
  const reopenButton = closed ? (
    <Button
      size="pill"
      variant="outline"
      disabled={reopenState !== 'idle'}
      aria-busy={reopenState !== 'idle'}
      onClick={reopen}
    >
      {reopenState === 'loading' ? <LoadingSpinner className="size-3" /> : <RotateCcw />}
      {t('workBoard.native.reopen', 'Reopen')}
    </Button>
  ) : null
  const [editing, setEditing] = useState(false)
  function editDescription() {
    setEditing(true)
  }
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
  const { finishCheck, summaryRef, todoRef } = useFinishCheck(
    item,
    blockers,
    showDetails,
    setDetails,
    showStage,
    focusSession
  )
  const linkSource = useWorkLinkSource(useDisplayedWorkspace(), item)
  const detailsLabel = t('workBoard.native.details', 'Details')
  const content = (
    <section
      aria-label={item.identifier}
      className={
        primaryWorktreeId ? 'flex min-w-0 flex-col' : 'flex min-h-0 min-w-0 flex-1 flex-col'
      }
    >
      {header &&
        createPortal(
          <WorkHeader
            primaryWorktreeId={primaryWorktreeId}
            workspaceResources={workspace?.resources}
            stage={drawer.stage}
            stageActions={stageActions}
            openStage={() => showStage(drawer.stage)}
            {...{ item, session, details, readOnly, openWorkspace, detailsRef, editDescription }}
            toggleDetails={drawer.toggleDetails}
            reopenButton={reopenButton}
            onStartCoordinator={primaryWorktreeId && !item.orcaCoordinator ? onStarted : undefined}
            confirmDone={() => save({ status: 'done' })}
            onDelete={() => setDeleting(true)}
          />,
          header
        )}
      {workspace?.archivedAt && !closed && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm text-muted-foreground">
          {t(
            'workBoard.native.restoreWorkspaceHint',
            'This workspace is archived. Restore it to edit this Work and start sessions.'
          )}
          <Action
            size="sm"
            variant="default"
            run={async () => {
              await boardRpc('workspace.restore', { id: workspace.id })
              await refresh()
            }}
          >
            {t('workBoard.native.restoreWorkspace', 'Restore workspace')}
          </Action>
        </div>
      )}
      <WorkBoardDocWatchBanner key={item.id} refresh={refresh} item={item} workspace={workspace} />
      {primaryWorktreeId ? (
        <WorkBoardNativeWorkspaceHost
          key={primaryWorktreeId}
          worktreeId={primaryWorktreeId}
          item={current}
          {...{ activity, session, focusRequest, consumeFocus, focusLocation, focusSession }}
        />
      ) : (
        <main className="min-h-0 min-w-0 flex-1">
          <WorkBoardSessionTabBar
            {...{ item, session, agents, activity, readOnly }}
            showCoordinatorPlaceholder={!item.directDirectory && !item.orcaCoordinator && !readOnly}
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
        </main>
      )}
      <WorkDrawer>
        <Tabs value={tab} onValueChange={withBoardUsage('tab', setTab)} className="h-full min-h-0">
          <WorkInspectorNav direct={!!item.directDirectory} />
          <WorkScrollArea surface="inspector" label={detailsLabel}>
            <h3 data-work-caption="">
              {t('workFirst.summaryLabel', 'Task summary')}
              <span className="font-mono">{item.identifier}</span>
            </h3>
            <header data-work-card="summary" className="grid min-w-0 gap-1.5">
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <WorkUpdated item={item} />
              <WorkItemProperties {...{ item, save, readOnly }} forceOpen={simulatorsOpen}>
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
            </header>
            <TabsContent data-work-stages="" value="stages" className="min-w-0">
              {!item.directDirectory && (
                <WorkBoardStageStrip
                  key={item.id + item.workflowPreset}
                  {...{
                    finishCheck,
                    target: drawer.target,
                    consumeStage: drawer.consumeStage,
                    item,
                    takeFirstStageRequest,
                    workspace,
                    refresh
                  }}
                  codexSessions={(item.orcaSessions ?? []).filter((s) => {
                    const key = workSessionKey(s)
                    const agent =
                      agents.find((a) => a.key === key)?.agent ??
                      activity?.workers.find(
                        (w) => w.sessionId === s.sessionId && w.kind === s.kind
                      )?.agent
                    return key !== item.orcaCoordinator && agent === 'codex'
                  })}
                  openDetails={(nextTab, action) => {
                    if (action === 'simulators') {
                      setSimulatorsOpen(true)
                    }
                    if (action === 'description') {
                      editDescription()
                      return
                    }

                    showDetails(nextTab)
                  }}
                  {...{ stageActions, selectChat }}
                />
              )}
              {!item.directDirectory && <WorkFacts item={item} workspace={workspace} />}
            </TabsContent>
            <TabsContent value="overview" className="min-w-0">
              <div className="space-y-6">
                <section>
                  <header className="mb-1 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-muted-foreground">
                      {t('workBoard.native.requirements', 'Requirements and linked documents')}
                    </h2>
                    {!readOnly && (
                      <Button size="xs" variant="ghost" onClick={editDescription}>
                        {t('workBoard.native.editDescription', 'Edit description')}
                      </Button>
                    )}
                  </header>
                  <AttachedWorkResources
                    description={item.description}
                    resources={workspace?.resources}
                  />
                  <WorkDescriptionView description={item.description} />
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
                  focusSession(item.id, workSessionKey(s), s)
                  if (!primaryWorktreeId) {
                    setDetails(false)
                  }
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
            {!item.directDirectory && (
              <TabsContent value="delivery">
                <WorkBoardDeliveryTab
                  {...{ finishCheck, summaryRef, item, workspace, refresh, reopenButton }}
                  updateStatus={(status) => save({ status })}
                  runDataReview={async () => {
                    const { session } = await boardRpc('runDataReview', { workId: item.id })
                    await refresh()
                    setDetails(false)
                    focusSession(item.id, workSessionKey(session), session)
                  }}
                  prs={data.prs}
                />
              </TabsContent>
            )}
            <TabsContent value="environment">
              <fieldset disabled={closed} className="min-w-0">
                <WorkEnvironment item={item} workspace={workspace} data={data} refresh={refresh} />
              </fieldset>
              {(item.contextSyncWarning || workspace?.agentsError) && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {item.contextSyncWarning || workspace?.agentsError}
                </p>
              )}
            </TabsContent>
          </WorkScrollArea>
        </Tabs>
      </WorkDrawer>
      {editing && !readOnly && (
        <WorkDescriptionDialog {...{ item, draftCache, save }} close={() => setEditing(false)} />
      )}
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
