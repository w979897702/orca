import { useWorkBoardWorkspace } from './use-work-board-workspace'
import { versionReviewActions } from './version-review-actions'
import { WorkBoardDailyBriefDialog } from './WorkBoardDailyBriefDialog'
import { releaseCalendarDay } from '../../../../shared/work-items/release-calendar'
import { buildDailyBrief } from '../../../../shared/work-items/daily-brief'
import { WorkBoardReleasesView } from './WorkBoardReleasesView'
import { WorkBoardDirectoryDialog } from './WorkBoardDirectoryDialog'
import { workSessionKey } from './work-board-session'
import { boardVersions, useReleaseCalendar } from './work-board-release-calendar'
import { WorkBoardToolbar } from './WorkBoardToolbar'
import { useAppStore } from '@/store'
import { scheduleDiffCount } from '../../../../shared/work-items/release-schedule'
import { usePrPoll, useScheduleSentinel } from './work-board-sentinels'
import { WorkBoardCommandList, useCockpitShortcuts } from './WorkBoardCommandList'
import {
  adjacentCommandItem,
  commandOverview,
  filterCommandItems,
  visibleCommandItems
} from './work-board-command-items'
import { useCockpitSession } from './use-cockpit-session'
import { usePinnedWork, usePinnedCollapse } from './use-pinned-work'
import { Plus, Zap } from 'lucide-react'
import { useWorkBoardDeviceConsole } from './WorkBoardDeviceConsoleDialog'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkBoardData } from './use-work-board-data'
import { useEffect, useRef, useState } from 'react'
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
export default function WorkBoardPage(props: {
  consoleOpen: boolean
  setConsoleOpen: (open: boolean) => void
  active: boolean
  onReady: () => void
}) {
  const { active, onReady } = props
  const t = useTranslate()
  const [view, setView] = useState('cockpit'),
    [query, setQuery] = useState(''),
    [selectedId, select] = useState<string>(),
    [create, setCreate] = useState<{ group: string | null; status: Item['status'] }>()
  const calendar = useReleaseCalendar(active)
  const schedule = useScheduleSentinel(active)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [calendarTab, setCalendarTab] = useState<'timeline' | 'schedule'>('timeline')
  const [selectedVersion, setSelectedVersion] = useState<string>()
  const [directory, setDirectory] = useState<'repositories' | 'workspaces'>()
  const [briefOpen, setBriefOpen] = useState(false)
  const [versionFilter, setVersionFilter] = useState<string | null>(null)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  const { pinnedIds, pinError, receivePins, pinRevision, placePin, removePin } = usePinnedWork()
  const { pinnedCollapsed, togglePinned } = usePinnedCollapse()
  const [history, setHistory] = useState(false)
  const [listCollapsed, setListCollapsed] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, WorkDescriptionDraft>>({})
  const sidebarExpandedByUser = useRef(false)
  const { data, error, refresh } = useWorkBoardData(active, receivePins, pinRevision)
  const firstStageRequest = useRef<string | null>(null)
  const [focusedChatWorkId, setFocusedChatWorkId] = useState<string>()
  const [importOpen, setImportOpen] = useState(false)
  const [intake, setIntake] = useState(false)
  const devices = useWorkBoardDeviceConsole(props, refresh, data?.settings)
  const { chatContainer, mountChat } = useWorkBoardChatContainer()
  useEffect(() => void onReady(), [onReady])
  const prError = usePrPoll(active, data?.snapshot.items, data?.prs, refresh)
  const cockpit = active && view === 'cockpit'
  useEffect(() => {
    if (!cockpit || sidebarExpandedByUser.current) {
      return
    }
    useAppStore.getState().setSidebarOpen(false)
    return useAppStore.subscribe((state, previous) => {
      if (state.sidebarOpen && !previous.sidebarOpen) {
        sidebarExpandedByUser.current = true
      }
    })
  }, [cockpit])
  const items = data?.snapshot.items ?? []
  const { unpinnedItems, decisionCount } = commandOverview(items, pinnedIds, data?.prs ?? {})
  const brief = buildDailyBrief({
    items: unpinnedItems,
    docItems: items,
    docWatch: data?.docWatch,
    calendar: calendar.state,
    dataReviewDispatches: data?.snapshot.dataReviewDispatches,
    dataReviewAcks: data?.snapshot.dataReviewAcks,
    prStatuses: data?.prs ?? {},
    schedule: schedule.state,
    today: releaseCalendarDay()
  })
  const versions = boardVersions(items, calendar.state)
  const version = versions.some((v) => v.version === versionFilter) ? versionFilter : null
  const openIntake = withBoardUsage('intake', () => setIntake(true))
  const { needle, matching, groups, decisions } = filterCommandItems(
    items,
    query,
    version,
    data?.prs ?? {},
    pinnedIds
  )
  const visible = visibleCommandItems(groups, decisionsOnly, history, pinnedCollapsed)
  const item =
    groups.pinned.find((row) => row.id === selectedId) ??
    visible.find((row) => row.id === selectedId) ??
    visible[0]
  if (cockpit && data && item?.id !== selectedId) {
    select(item?.id)
  }
  function openFromBoard(workId: string) {
    const target = items.find((row) => row.id === workId)
    if (target && ['done', 'canceled'].includes(target.display?.status ?? target.status)) {
      setHistory(true)
    }
    setDecisionsOnly(false)
    setVersionFilter(null)
    select(workId)
    setView('cockpit')
  }
  const workspaceHost = useWorkBoardWorkspace(
    cockpit,
    item,
    data?.spaces.find((s) => s.id === item?.workspaceId)
  )
  const selection = useCockpitSession(cockpit, items, item, (id) => {
    if (id !== item?.id) {
      setQuery('')
      openFromBoard(id)
    }
    setFocusedChatWorkId(id)
  })
  const { session, selectSession, focusSession } = selection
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
  function viewVersion(key: string | null, workId?: string) {
    setReleaseOpen(false)
    setBriefOpen(false)
    select((current) => workId ?? current)
    setQuery('')
    setDecisionsOnly(false)
    setVersionFilter(key)
    setHistory(true)
    setListCollapsed(false)
    setView('cockpit')
  }
  const reviewActions = versionReviewActions(refresh, (workId, session) => {
    viewVersion(null, workId)
    focusSession(workId, workSessionKey(session))
  })
  function move(step: number, fromId?: string) {
    const target = adjacentCommandItem(visible, fromId ?? item?.id, step)
    if (!target) {
      return
    }
    setFocusedChatWorkId(undefined)
    select(target.id)
    return target.id
  }
  useCockpitShortcuts(cockpit && !releaseOpen, move)
  if (!active) {
    return devices.dialog
  }
  const decisionIndex = decisions.findIndex((row) => row.id === item?.id)
  const otherDecisions = decisions.length - Number(decisionIndex !== -1)
  return (
    <section
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      onFocusCapture={(event) =>
        setFocusedChatWorkId(chatContainer.contains(event.target) ? item?.id : undefined)
      }
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <WorkBoardToolbar
        {...{ view, setView, query, setQuery, decisionCount, listCollapsed, refresh }}
        scheduleCount={scheduleDiffCount(schedule.state?.unreadDiff)}
        restoreList={() => setListCollapsed(false)}
        onExpandSidebar={() => (sidebarExpandedByUser.current = true)}
        loaded={!!data}
        focusCount={brief.totalFocusCount}
        openReleases={() => {
          setCalendarTab('timeline')
          setReleaseOpen(true)
        }}
        openBrief={() => setBriefOpen(true)}
        openDirectory={setDirectory}
        deviceCount={devices.onlineCount}
        openSettings={devices.open}
        openIntake={openIntake}
        openImport={() => setImportOpen(true)}
        openCreate={() => setCreate({ group: null, status: 'todo' })}
      />
      {(error || pinError || prError) && (
        <p role="alert" className="p-3 text-destructive">
          {error || pinError || prError}
        </p>
      )}
      <div
        className={
          view === 'cockpit'
            ? 'flex min-h-0 min-w-0 flex-1 overflow-hidden'
            : 'flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4'
        }
      >
        {data ? (
          view === 'board' ? (
            <WorkBoardKanban
              create={(group, status) => setCreate({ group, status })}
              {...{ data, query, refresh }}
              calendar={calendar.state?.versions ?? []}
              visible={matching}
              open={openFromBoard}
            />
          ) : (
            <>
              {!listCollapsed && (
                <WorkBoardCommandList
                  snapshot={data.snapshot}
                  {...{ refresh, versions, version }}
                  {...reviewActions}
                  openReadiness={(key) => {
                    setSelectedVersion(key)
                    setCalendarTab('timeline')
                    setReleaseOpen(true)
                  }}
                  setVersion={setVersionFilter}
                  decisionCount={decisions.length}
                  {...{ placePin, removePin, pinnedCollapsed, togglePinned }}
                  prs={data.prs}
                  toggleDecisions={() => setDecisionsOnly(!decisionsOnly)}
                  toggleHistory={() => setHistory(!history)}
                  selected={item?.id}
                  select={(id) => {
                    if (id === item?.id) {
                      selectSession(session && workSessionKey(session))
                    }
                    select(id)
                  }}
                  {...{ move, groups, decisionsOnly, history }}
                  collapse={() => setListCollapsed(true)}
                />
              )}
              {item ? (
                <WorkBoardWorkbench
                  key={item.id}
                  {...{ data, item, otherDecisions }}
                  nextDecision={() => select(decisions[(decisionIndex + 1) % decisions.length].id)}
                  draft={drafts[item.id]}
                  setDraft={(draft) =>
                    setDrafts((current) => {
                      const next = { ...current }
                      if (draft) {
                        next[item.id] = draft
                      } else {
                        delete next[item.id]
                      }
                      return next
                    })
                  }
                  takeFirstStageRequest={() => {
                    if (firstStageRequest.current !== item.id) {
                      return false
                    }
                    firstStageRequest.current = null
                    return true
                  }}
                  openSimulatorSettings={devices.open}
                  {...workspaceHost}
                  {...selection}
                  {...{ mountChat, refresh }}
                />
              ) : (
                <div className="m-auto flex flex-col items-center gap-3">
                  <p className="text-sm text-muted-foreground">
                    {!items.length
                      ? t('workBoard.cockpit.empty', 'Create your first Work to get started.')
                      : decisionsOnly && !needle
                        ? t(
                            'workBoard.inbox.empty',
                            'All clear. No tasks are waiting for your decision.'
                          )
                        : !needle && groups.history.length
                          ? t(
                              'workBoard.cockpit.historyOnly',
                              'Expand History to view finished work.'
                            )
                          : t('components.native-chat.find.noResults', 'No results')}
                  </p>
                  {!items.length && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={openIntake}>
                        <Zap />
                        {t('workBoard.intake.title', 'Quick intake')}
                      </Button>
                      <Button size="sm" onClick={() => setCreate({ group: null, status: 'todo' })}>
                        <Plus />
                        {t('workBoard.native.newWork', 'New Work')}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )
        ) : (
          !error && t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
        )}
      </div>
      {releaseOpen && data && (
        <WorkBoardReleasesView
          prs={data.prs}
          brief={brief}
          close={() => setReleaseOpen(false)}
          state={calendar.state}
          error={calendar.error}
          updated={calendar.updated}
          {...{ versions, schedule, refresh, viewVersion }}
          {...reviewActions}
          tab={calendarTab}
          setTab={setCalendarTab}
          selectedVersion={selectedVersion}
          selectVersion={setSelectedVersion}
        />
      )}
      {briefOpen && (
        <WorkBoardDailyBriefDialog
          brief={brief}
          {...reviewActions}
          close={() => setBriefOpen(false)}
          viewVersion={viewVersion}
          openWork={(id) => viewVersion(null, id)}
          openSchedule={() => {
            setBriefOpen(false)
            setCalendarTab('schedule')
            setReleaseOpen(true)
          }}
        />
      )}
      {directory && data && (
        <WorkBoardDirectoryDialog
          {...{ directory, data, refresh }}
          close={() => setDirectory(undefined)}
        />
      )}
      {data && intake && (
        <WorkBoardQuickIntakeDialog
          repos={data.repos}
          close={() => setIntake(false)}
          open={async (workId, startFirst) => {
            firstStageRequest.current = startFirst ? workId : null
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
      {create !== undefined && (
        <WorkBoardCreateDialog
          imported={openImported}
          initialGroup={create.group}
          initialStatus={create.status}
          close={() => setCreate(undefined)}
          refresh={refresh}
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
      {devices.dialog}
    </section>
  )
}
