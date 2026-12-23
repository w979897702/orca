import { CompletedCleanup } from './WorkBoardCleanup'
import { markAllWorkRead } from './work-board-unread'
import { useReleaseNavigation, useReleaseVisibility } from './use-release-navigation'
import { useWorkBoardWorkspace, useBoardNavigation } from './use-work-board-workspace'
import { versionReviewActions } from './version-review-actions'
import { WorkWaitingList } from './WorkWaitingList'
import { WorkBoardDailyBriefDialog, DocumentReturn } from './WorkBoardDailyBriefDialog'
import { WorkBoardReleasesView } from './WorkBoardReleasesView'
import { WorkBoardDirectoryDialog } from './WorkBoardDirectoryDialog'
import { workSessionKey } from './work-board-session'
import { useCommandBoard } from './use-command-board'
import { useInboxNavigation } from '@/work-first/use-inbox-navigation'
import { VersionScope, useReleaseCalendar } from './work-board-release-calendar'
import { WorkRunningPopover } from '@/work-first/WorkRunningPopover'
import { WorkRowActionsProvider } from './WorkRowActions'
import { WorkGlobalNav } from '@/work-first/WorkGlobalNav'
import { useMyPrNavigation } from './use-my-pr-navigation'
import { WorkInbox } from '@/work-first/WorkInbox'
import { WorkFirstShell, useWorkShell } from '@/work-first/WorkFirstShell'
import { restoreWorkFocus } from '@/work-first/shell-preferences'
import { WorkDrawer } from '@/work-first/WorkDrawer'
import { scheduleDiffCount } from '../../../../shared/work-items/release-schedule'
import { usePrPoll, useScheduleSentinel } from './work-board-sentinels'
import { WorkBoardCommandList } from './WorkBoardCommandList'
import { useCockpitSession } from './use-cockpit-session'
import { usePinnedWork, usePinnedCollapse } from './use-pinned-work'
import { WorkEmpty } from '@/work-first/WorkEmpty'
import { useWorkBoardDeviceConsole } from './WorkBoardDeviceConsoleDialog'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkBoardData } from './use-work-board-data'
import { useAppStore } from '@/store'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { withBoardUsage, type Item } from './work-board-rpc'
import { WorkBoardKanban } from './WorkBoardKanban'
import { WorkBoardQuickIntakeDialog } from './WorkBoardQuickIntakeDialog'
import { WorkBoardImportWorkspaceDialog } from './WorkBoardImportWorkspaceDialog'
import { WorkBoardCreateDialog } from './WorkBoardCreateDialog'
import { WorkBoardEmbeddedChat, useWorkBoardChatContainer } from './WorkBoardEmbeddedChat'
import type { WorkDescriptionDraft } from './WorkDescriptionView'
import { WorkBoardWorkbench } from './WorkBoardWorkbench'

export type { BoardData } from './use-work-board-data'
type NewWork = Pick<Item, 'status'> & { group: string | null; directory?: string }
export default function WorkBoardPage(props: {
  consoleOpen: boolean
  setConsoleOpen: (open: boolean) => void
  active: boolean
  onReady: () => void
}) {
  const { active, onReady } = props
  const t = useTranslate()
  const [view, setView] = useState('cockpit')
  const [create, setCreate] = useState<NewWork>()
  const [header, setHeader] = useState<HTMLDivElement | null>(null)
  const [directory, setDirectory] = useState<'repositories' | 'workspaces'>()
  const [briefOpen, setBriefOpen] = useState<boolean | 'docs'>(false)
  const navigation = useBoardNavigation(setView)
  const { query, setQuery, decisionsOnly, history, setHistory } = navigation
  const { pinnedIds, pinError, receivePins, pinRevision, placePin, removePin } = usePinnedWork()
  const { pinnedCollapsed, togglePinned } = usePinnedCollapse()
  const searchRef = useRef<HTMLInputElement>(null)
  const detailsRef = useRef<HTMLButtonElement>(null)
  const { setListCollapsed, setOverview, setTaskView } = useWorkShell()
  const draftCache = useRef(new Map<string, WorkDescriptionDraft>())
  const full = view === 'board' || !!directory
  const pins = { receivePins, pinRevision }
  const { data, error, refresh, more } = useWorkBoardData(active, pins, navigation, directory, full)
  const releaseEnabled = useReleaseVisibility(data, navigation, view, setView)
  const calendar = useReleaseCalendar(active && releaseEnabled)
  const schedule = useScheduleSentinel(active && releaseEnabled)
  const releaseOpen = releaseEnabled && view === 'calendar'
  const [startWorkId, setStartWorkId] = useState<string>()
  const firstStageRequest = useRef<string | null>(null)
  const [focusedChatWorkId, setFocusedChatWorkId] = useState<string>()
  const [importOpen, setImportOpen] = useState(false)
  const [intake, setIntake] = useState(false)
  const devices = useWorkBoardDeviceConsole(props, refresh, data?.settings)
  const { chatContainer, mountChat } = useWorkBoardChatContainer()
  useEffect(onReady, [onReady])
  const prError = usePrPoll(active, data?.snapshot.items, data?.prs, refresh)
  const cockpit = active && view === 'cockpit'
  const showList = () => setView('cockpit')
  function search() {
    setListCollapsed(false)
    requestAnimationFrame(() => searchRef.current?.select())
  }
  const command = useCommandBoard(
    data,
    calendar.state,
    schedule.state,
    navigation,
    pinnedIds,
    pinnedCollapsed
  )
  const { items, waitingRows, brief, versions, version } = command
  const { needle, matching, groups, decisions, item } = command
  const openIntake = withBoardUsage('intake', () => setIntake(true))
  const openCreate = () => setCreate({ group: null, status: 'todo' })
  const { move, openFromBoard, openFromBrief } = useInboxNavigation(command, navigation, {
    active,
    cockpit,
    loaded: !!data,
    setBriefOpen,
    setListCollapsed,
    showList,
    setFocusedChatWorkId,
    search,
    detailsRef,
    openCreate
  })
  const workspaceHost = useWorkBoardWorkspace(
    cockpit,
    item,
    data?.spaces.find((s) => s.id === item?.workspaceId)
  )
  const selection = useCockpitSession(cockpit, items, item, navigation.focus, (id) => {
    if (!cockpit || id !== item?.id) {
      openFromBoard(id)
    }
    setFocusedChatWorkId(id)
  })
  const { session, focusSession } = selection
  const links = { item, navigation, openFromBoard, focusSession }
  const { prView, prReturn } = useMyPrNavigation({ data, active, refresh, view, setView, ...links })
  useLayoutEffect(() => {
    setOverview(!cockpit)
    if (cockpit) {
      restoreWorkFocus()
    }
  }, [cockpit, setOverview])
  async function openImported(created: Item[], pin: boolean) {
    await refresh()
    if (pin) {
      for (const work of created) {
        placePin(work.id, null, false)
      }
    }
    setQuery('')
    setListCollapsed(false)
    openFromBoard(created[0].id)
    setHistory(['done', 'canceled'].includes(created[0].status))
  }
  const { returnBar, openReadiness, viewVersion, openSchedule, releaseProps } =
    useReleaseNavigation({
      cockpit,
      releaseOpen,
      item,
      spaces: data?.spaces,
      versions,
      navigation,
      showList,
      setReleaseOpen: () => setView('calendar'),
      setBriefOpen,
      setListCollapsed
    })
  const reviewActions = versionReviewActions(refresh, (workId, session) => {
    viewVersion(null, workId)
    focusSession(workId, workSessionKey(session), session)
  })
  if (!active) {
    return devices.dialog
  }
  const renderWaitingList = (rows: typeof waitingRows) => (
    <WorkWaitingList
      rows={rows}
      prs={data?.prs}
      version={version}
      closeBrief={setBriefOpen}
      focus={focusSession}
    />
  )
  const board = (
    <section
      data-work-canvas=""
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      onFocusCapture={(event) =>
        setFocusedChatWorkId(chatContainer.contains(event.target) ? item?.id : undefined)
      }
      className={`order-first flex min-h-0 min-w-0 flex-col bg-background text-foreground ${workspaceHost.primaryWorktreeId ? 'shrink-0' : 'flex-1'}`}
    >
      <WorkFirstShell>
        <WorkInbox
          {...{ query, setQuery, searchRef, refresh, view, setView, openCreate, openIntake }}
          markAllRead={() => markAllWorkRead(items)}
          running={<WorkRunningPopover {...{ items, focusSession }} select={openFromBoard} />}
          bindDirectory={() => {
            void window.api.repos.pickDirectory().then((directory) => {
              if (directory) {
                setCreate({ group: null, status: 'todo', directory })
              }
            })
          }}
          loaded={!!data}
          openDirectory={setDirectory}
          deviceCount={devices.onlineCount}
          openSettings={devices.open}
          openImport={() => setImportOpen(true)}
        >
          {(actions) =>
            data ? (
              <WorkRowActionsProvider {...{ refresh, focusSession }} spaces={data.spaces}>
                <WorkBoardCommandList
                  documents={{
                    count: brief.allDocUpdates.length,
                    open: () => setBriefOpen('docs')
                  }}
                  snapshot={data.snapshot}
                  {...{ refresh, versions, version }}
                  waitingList={renderWaitingList(waitingRows)}
                  {...reviewActions}
                  openReadiness={openReadiness}
                  setVersion={(key) => {
                    showList()
                    navigation.setVersionFilter(key)
                  }}
                  decisionCount={decisions.length}
                  {...{ placePin, removePin, pinnedCollapsed, togglePinned }}
                  prs={data.prs}
                  toggleDecisions={() => {
                    showList()
                    navigation.setDecisionsOnly(!decisionsOnly)
                  }}
                  more={more}
                  toggleHistory={() => setHistory(!history)}
                  selected={item?.id}
                  {...{ move, groups, decisionsOnly, history }}
                  select={openFromBoard}
                  actions={actions}
                />
              </WorkRowActionsProvider>
            ) : null
          }
        </WorkInbox>
      </WorkFirstShell>
      <WorkGlobalNav
        {...{ view, showList, setHeader }}
        count={data?.myOpenPrs?.issueCount ?? 0}
        focusCount={brief.totalFocusCount}
        scheduleCount={scheduleDiffCount(schedule.state?.unreadDiff)}
        loaded={!!data}
        openPrs={() => setView('prs')}
        openReleases={() => openReadiness()}
        openBrief={() => setBriefOpen(true)}
      />
      {(error || pinError || prError) && (
        <p role="alert" className="p-3 text-destructive">
          {error || pinError || prError}{' '}
          <Button variant="ghost" size="sm" onClick={() => void refresh()}>
            {t('workBoard.native.refresh', 'Refresh')}
          </Button>
        </p>
      )}
      {prView}
      {!releaseOpen && view !== 'prs' && (
        <div
          className={
            view === 'cockpit'
              ? workspaceHost.primaryWorktreeId
                ? 'flex min-w-0 flex-col'
                : 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
              : 'flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4'
          }
        >
          {data ? (
            view === 'board' ? (
              <WorkBoardKanban
                create={(group, status) => setCreate({ group, status })}
                {...{ data, query, refresh }}
                visible={matching}
                open={openFromBoard}
              />
            ) : (
              <>
                {prReturn}
                {releaseEnabled && returnBar}
                <DocumentReturn close={command.closeDocument} />
                {item ? (
                  <WorkBoardWorkbench
                    header={header}
                    key={item.id}
                    startFirst={item.id === startWorkId}
                    {...{ data, item, draftCache, detailsRef }}
                    takeFirstStageRequest={() => {
                      if (firstStageRequest.current !== item.id) {
                        return false
                      }
                      firstStageRequest.current = null
                      setStartWorkId(undefined)
                      return true
                    }}
                    openSimulatorSettings={devices.open}
                    {...workspaceHost}
                    {...selection}
                    {...{ mountChat, refresh }}
                  />
                ) : (
                  <WorkEmpty
                    empty={!items.length}
                    {...{ decisionsOnly, needle, openIntake }}
                    history={!!groups.history.length}
                    create={openCreate}
                  />
                )}
              </>
            )
          ) : (
            !error && t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
          )}
        </div>
      )}
      {cockpit && !item && (
        <WorkDrawer>
          <p className="p-4 text-sm text-muted-foreground">
            {t('workFirst.noWorkspace', 'Select a Work with a workspace to browse code.')}
          </p>
        </WorkDrawer>
      )}
      {releaseOpen && data && (
        <WorkBoardReleasesView
          prs={data.prs}
          state={calendar.state}
          error={calendar.error}
          updated={calendar.updated}
          {...{ versions, schedule, refresh, brief }}
          {...releaseProps}
          {...reviewActions}
        />
      )}
      {briefOpen && data && (
        <WorkBoardDailyBriefDialog
          docsOnly={briefOpen === 'docs'}
          sourceError={error}
          {...{ brief, viewVersion, refresh, data }}
          waitingList={renderWaitingList(waitingRows.filter((row) => !row.pinned))}
          {...reviewActions}
          close={() => setBriefOpen(false)}
          openWork={(id) => openFromBrief(id, briefOpen === 'docs')}
          focusSession={focusSession}
          openSchedule={openSchedule}
        />
      )}
      {directory && data && (
        <WorkBoardDirectoryDialog
          {...{ directory, setDirectory, data, refresh }}
          close={() => setDirectory(undefined)}
        />
      )}
      {data && intake && (
        <WorkBoardQuickIntakeDialog
          initialVersion={versions.find((v) => v.version === version)?.label ?? null}
          repos={data.repos}
          close={() => setIntake(false)}
          open={async (workId, startFirst) => {
            firstStageRequest.current = startFirst ? workId : null
            setStartWorkId(startFirst ? workId : undefined)
            if (startFirst) {
              setTaskView({ workId, tab: 'stages' })
              useAppStore.setState({ workDrawerOpen: true, workDrawerSection: 'task' })
            }
            await refresh()
            setQuery('')
            openFromBoard(workId)
            setIntake(false)
          }}
        />
      )}
      {importOpen && (
        <WorkBoardImportWorkspaceDialog
          close={() => setImportOpen(false)}
          imported={openImported}
        />
      )}
      {create !== undefined && data && (
        <WorkBoardCreateDialog
          repos={data.repos}
          imported={openImported}
          initial={create}
          close={() => setCreate(undefined)}
        />
      )}
      {!workspaceHost.primaryWorktreeId && (
        <WorkBoardEmbeddedChat
          container={chatContainer}
          focused={!!item && focusedChatWorkId === item.id}
          readOnly={workspaceHost.readOnly}
          session={cockpit && session?.kind === 'chat' ? session : undefined}
        />
      )}
      <CompletedCleanup refresh={refresh} />
      {devices.dialog}
    </section>
  )
  return (
    <VersionScope enabled={releaseEnabled} items={items} calendar={calendar.state}>
      {board}
    </VersionScope>
  )
}
