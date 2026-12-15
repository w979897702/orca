import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  useWorkBoardWorkspace,
  useCockpitSidebar,
  useBoardNavigation
} from './use-work-board-workspace'
import { versionReviewActions } from './version-review-actions'
import { WorkWaitingList } from './WorkWaitingList'
import { WorkBoardDailyBriefDialog } from './WorkBoardDailyBriefDialog'
import { WorkBoardReleasesView } from './WorkBoardReleasesView'
import { WorkBoardDirectoryDialog } from './WorkBoardDirectoryDialog'
import { workSessionKey } from './work-board-session'
import { useCommandBoard } from './use-command-board'
import { adjacentCommandItem } from './work-board-command-items'
import { VersionScope, useReleaseCalendar } from './work-board-release-calendar'
import { WorkBoardToolbar } from './WorkBoardToolbar'
import { scheduleDiffCount } from '../../../../shared/work-items/release-schedule'
import { usePrPoll, useScheduleSentinel } from './work-board-sentinels'
import { useCockpitShortcuts } from './use-cockpit-shortcuts'
import { WorkBoardCommandList } from './WorkBoardCommandList'
import { useCockpitSession } from './use-cockpit-session'
import { usePinnedWork, usePinnedCollapse } from './use-pinned-work'
import { Plus, Zap } from 'lucide-react'
import { useWorkBoardDeviceConsole } from './WorkBoardDeviceConsoleDialog'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkBoardData } from './use-work-board-data'
import { useAppStore } from '@/store'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { withBoardUsage, trackBoardUsage, type Item } from './work-board-rpc'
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
    [create, setCreate] = useState<{ group: string | null; status: Item['status'] }>()
  const calendar = useReleaseCalendar(active)
  const schedule = useScheduleSentinel(active)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [calendarTab, setCalendarTab] = useState<'timeline' | 'schedule'>('timeline')
  const [selectedVersion, setSelectedVersion] = useState<string>()
  const [directory, setDirectory] = useState<'repositories' | 'workspaces'>()
  const [briefOpen, setBriefOpen] = useState(false)
  const navigation = useBoardNavigation(setView)
  const { query, setQuery, selectedId, select, decisionsOnly } = navigation
  const { pinnedIds, pinError, receivePins, pinRevision, placePin, removePin } = usePinnedWork()
  const { pinnedCollapsed, togglePinned } = usePinnedCollapse()
  const { history, setHistory } = navigation
  const searchRef = useRef<HTMLInputElement>(null)
  const detailsRef = useRef<HTMLButtonElement>(null)
  const [listCollapsed, setListCollapsed] = useState(false)
  const draftCache = useRef(new Map<string, WorkDescriptionDraft>())
  const { data, error, refresh } = useWorkBoardData(active, receivePins, pinRevision)
  const firstStageRequest = useRef<string | null>(null)
  const [focusedChatWorkId, setFocusedChatWorkId] = useState<string>()
  const [importOpen, setImportOpen] = useState(false)
  const [intake, setIntake] = useState(false)
  const devices = useWorkBoardDeviceConsole(props, refresh, data?.settings)
  const { chatContainer, mountChat } = useWorkBoardChatContainer()
  useEffect(onReady, [onReady])
  const prError = usePrPoll(active, data?.snapshot.items, data?.prs, refresh)
  const cockpit = active && view === 'cockpit'
  const onExpandSidebar = useCockpitSidebar(cockpit)
  const command = useCommandBoard(
    data,
    calendar.state,
    schedule.state,
    navigation,
    pinnedIds,
    pinnedCollapsed
  )
  const { items, waitingRows, decisionCount, brief, versions, version } = command
  const { needle, matching, groups, decisions, visible, item } = command
  const openIntake = withBoardUsage('intake', () => setIntake(true))
  function openFromBoard(workId: string) {
    const target = items.find((row) => row.id === workId)
    if (target && ['done', 'canceled'].includes(target.display?.status ?? target.status)) {
      setHistory(true)
    }
    if (
      !target ||
      (!visible.includes(target) &&
        !groups.pinned.includes(target) &&
        (decisionsOnly || !groups.history.includes(target)))
    ) {
      navigation.resetFilters(null)
    }
    select(workId)
    setView('cockpit')
  }
  const jumpId = useAppStoreKey('pendingWorkBoardId')
  const jump = useEffectEvent((id: string) => {
    setBriefOpen(false)
    setReleaseOpen(false)
    setListCollapsed(false)
    openFromBoard(id)
    useAppStore.setState({ pendingWorkBoardId: undefined })
  })
  useLayoutEffect(() => {
    if (active && jumpId && items.some((row) => row.id === jumpId)) {
      jump(jumpId)
    } else if (cockpit && data && item?.id !== selectedId) {
      select(item?.id)
    }
  }, [active, jumpId, items, cockpit, data, item?.id, selectedId, select])
  const workspaceHost = useWorkBoardWorkspace(
    cockpit,
    item,
    data?.spaces.find((s) => s.id === item?.workspaceId)
  )
  const selection = useCockpitSession(cockpit, items, item, (id) => {
    if (!cockpit || id !== item?.id) {
      openFromBoard(id)
    }
    setFocusedChatWorkId(id)
  })
  const { session, focusSession } = selection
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
    navigation.resetFilters(key)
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
  const { otherDecisions, next } = command
  function nextDecision() {
    openFromBoard(next.id)
  }
  useCockpitShortcuts(cockpit && !releaseOpen && !!data, move, {
    Slash: () => searchRef.current?.select(),
    KeyJ:
      otherDecisions > 0
        ? () => {
            trackBoardUsage('next', 'hotkey')
            nextDecision()
          }
        : undefined,
    KeyD: item ? () => detailsRef.current?.click() : undefined,
    KeyN: () => {
      trackBoardUsage('intake', 'hotkey')
      setIntake(true)
    }
  })
  if (!active) {
    return devices.dialog
  }
  const waitingList = (
    <WorkWaitingList
      rows={waitingRows}
      version={version}
      closeBrief={setBriefOpen}
      focus={focusSession}
    />
  )
  const board = (
    <section
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      onFocusCapture={(event) =>
        setFocusedChatWorkId(chatContainer.contains(event.target) ? item?.id : undefined)
      }
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <WorkBoardToolbar
        {...{ view, setView, query, setQuery, searchRef, decisionCount, listCollapsed, refresh }}
        scheduleCount={scheduleDiffCount(schedule.state?.unreadDiff)}
        restoreList={() => setListCollapsed(false)}
        onExpandSidebar={onExpandSidebar}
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
              visible={matching}
              open={openFromBoard}
            />
          ) : (
            <>
              {!listCollapsed && (
                <WorkBoardCommandList
                  snapshot={data.snapshot}
                  {...{ refresh, versions, version, waitingList }}
                  {...reviewActions}
                  openReadiness={(key) => {
                    setSelectedVersion(key)
                    setCalendarTab('timeline')
                    setReleaseOpen(true)
                  }}
                  setVersion={navigation.setVersionFilter}
                  decisionCount={decisions.length}
                  {...{ placePin, removePin, pinnedCollapsed, togglePinned }}
                  prs={data.prs}
                  toggleDecisions={() => navigation.setDecisionsOnly(!decisionsOnly)}
                  toggleHistory={() => setHistory(!history)}
                  selected={item?.id}
                  {...{ move, groups, decisionsOnly, history, select }}
                  collapse={() => setListCollapsed(true)}
                />
              )}
              {item ? (
                <WorkBoardWorkbench
                  key={item.id}
                  {...{ data, item, otherDecisions }}
                  {...{ nextDecision, draftCache, detailsRef }}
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
          close={() => setReleaseOpen(false)}
          state={calendar.state}
          error={calendar.error}
          updated={calendar.updated}
          {...{ versions, schedule, refresh, viewVersion, selectedVersion, brief }}
          {...reviewActions}
          tab={calendarTab}
          setTab={setCalendarTab}
          selectVersion={setSelectedVersion}
        />
      )}
      {briefOpen && data && (
        <WorkBoardDailyBriefDialog
          {...{ brief, viewVersion, refresh, data, waitingList }}
          {...reviewActions}
          close={() => setBriefOpen(false)}
          openWork={(id) => {
            setBriefOpen(false)
            setListCollapsed(false)
            openFromBoard(id)
          }}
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
          initialVersion={versions.find((v) => v.version === version)?.label ?? null}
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
      {devices.dialog}
    </section>
  )
  return (
    <VersionScope items={items} calendar={calendar.state}>
      {board}
    </VersionScope>
  )
}
