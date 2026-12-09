import { WorkBoardDailyBriefDialog } from './WorkBoardDailyBriefDialog'
import { releaseCalendarDay } from '../../../../shared/work-items/release-calendar'
import { buildDailyBrief } from '../../../../shared/work-items/daily-brief'
import { WorkBoardReleaseCalendarDialog } from './WorkBoardReleaseCalendarDialog'
import { boardVersions, useReleaseCalendar } from './work-board-release-calendar'
import { WorkBoardToolbar } from './WorkBoardToolbar'
import { useAppStore } from '@/store'
import { scheduleDiffCount } from '../../../../shared/work-items/release-schedule'
import { usePrPoll, useScheduleSentinel } from './work-board-sentinels'
import { WorkBoardCommandList, useCockpitShortcuts } from './WorkBoardCommandList'
import {
  commandNeedsDecision,
  filterCommandItems,
  visibleCommandItems
} from './work-board-command-items'
import { usePinnedWork } from './use-pinned-work'
import { Plus, Zap } from 'lucide-react'
import { WorkBoardSimulatorSettingsDialog } from './WorkBoardSimulatorSettingsDialog'
import { useTranslate } from '@/i18n/use-translate'
import { useWorkBoardData } from './use-work-board-data'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Item } from './work-board-rpc'
import { WorkBoardKanban } from './WorkBoardKanban'
import { WorkBoardQuickIntakeDialog } from './WorkBoardQuickIntakeDialog'
import { WorkBoardImportWorkspaceDialog } from './WorkBoardImportWorkspaceDialog'
import { WorkBoardCreateDialog } from './WorkBoardCreateDialog'
import { WorkBoardEmbeddedChat } from './WorkBoardEmbeddedChat'
import { workSessionKey } from './work-board-session'
import { WorkBoardWorkbench, type WorkDescriptionDraft } from './WorkBoardWorkbench'
import { WorkBoardRepositoriesView } from './WorkBoardRepositoriesView'
import { WorkBoardWorkspacesView } from './WorkBoardEnvironment'

export type { BoardData } from './use-work-board-data'
export default function WorkBoardPage({
  active,
  onReady
}: {
  active: boolean
  onReady: () => void
}) {
  const t = useTranslate()
  const [view, setView] = useState('cockpit'),
    [query, setQuery] = useState(''),
    [selectedId, select] = useState<string>(),
    [sessionKeys, setSessionKeys] = useState<Record<string, string | undefined>>({}),
    [create, setCreate] = useState<{ group: string | null; status: Item['status'] }>()
  const calendar = useReleaseCalendar(active)
  const schedule = useScheduleSentinel(active)
  const [calendarTab, setCalendarTab] = useState<'timeline' | 'schedule'>()
  const [briefOpen, setBriefOpen] = useState(false)
  const [versionFilter, setVersionFilter] = useState<string | null>(null)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  const { pinnedIds, prunePins, placePin, removePin } = usePinnedWork()
  const [history, setHistory] = useState(false)
  const [listCollapsed, setListCollapsed] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, WorkDescriptionDraft>>({})
  const sidebarExpandedByUser = useRef(false)
  const { data, error, refresh } = useWorkBoardData(active, prunePins)
  const firstStageRequest = useRef<string | null>(null)
  const [focusedChatWorkId, setFocusedChatWorkId] = useState<string>()
  const [importOpen, setImportOpen] = useState(false)
  const [intake, setIntake] = useState(false)
  const [simulatorSettingsOpen, setSimulatorSettingsOpen] = useState(false)
  const [chatContainer] = useState(() => {
    const container = document.createElement('div')
    container.className = 'h-full min-h-0 min-w-0'
    return container
  })
  const mountChat = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) {
        node.append(chatContainer)
        return () => chatContainer.remove()
      }
      return undefined
    },
    [chatContainer]
  )
  useEffect(() => {
    onReady()
  }, [onReady])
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
  const today = releaseCalendarDay()
  const brief = buildDailyBrief({
    items,
    calendar: calendar.state,
    prStatuses: data?.prs ?? {},
    schedule: schedule.state,
    today
  })
  const versions = boardVersions(items, calendar.state?.versions ?? [])
  const version = versions.some((v) => v.version === versionFilter) ? versionFilter : null
  const { needle, matching, groups, decisions } = filterCommandItems(
    items,
    query,
    version,
    data?.prs ?? {},
    pinnedIds
  )
  const visible = visibleCommandItems(groups, decisionsOnly, history)
  const item = visible.find((row) => row.id === selectedId) ?? visible[0]
  if (cockpit && data && item?.id !== selectedId) {
    select(item?.id)
  }
  const session =
    item?.orcaSessions?.find((s) => workSessionKey(s) === sessionKeys[item.id]) ??
    item?.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator) ??
    (item?.directDirectory
      ? (item.orcaSessions?.find((s) => s.kind === 'chat') ?? item.orcaSessions?.[0])
      : undefined)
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
    setCalendarTab(undefined)
    setBriefOpen(false)
    select((current) => workId ?? current)
    setQuery('')
    setDecisionsOnly(false)
    setVersionFilter(key)
    setHistory(true)
    setListCollapsed(false)
    setView('cockpit')
  }
  function move(step: number, fromId?: string) {
    const currentId = fromId ?? item?.id
    const index = visible.findIndex((row) => row.id === currentId)
    if (index === -1) {
      return undefined
    }
    const target = visible[(index + step + visible.length) % visible.length]
    setFocusedChatWorkId(undefined)
    select(target.id)
    return target.id
  }
  useCockpitShortcuts(cockpit, move)
  if (!active) {
    return null
  }
  const decisionIndex = decisions.findIndex((row) => row.id === item?.id)
  const otherDecisions = decisions.length - Number(decisionIndex !== -1)
  const decisionCount = items.filter((row) => commandNeedsDecision(row, data?.prs ?? {})).length
  return (
    <section
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      onFocusCapture={(event) =>
        setFocusedChatWorkId(chatContainer.contains(event.target) ? item?.id : undefined)
      }
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <WorkBoardToolbar
        view={view}
        setView={setView}
        query={query}
        setQuery={setQuery}
        decisionCount={decisionCount}
        scheduleCount={scheduleDiffCount(schedule.state?.unreadDiff)}
        listCollapsed={listCollapsed}
        restoreList={() => setListCollapsed(false)}
        onExpandSidebar={() => (sidebarExpandedByUser.current = true)}
        loaded={!!data}
        refresh={refresh}
        focusCount={brief.totalFocusCount}
        openBrief={() => setBriefOpen(true)}
        openCalendar={() => setCalendarTab('timeline')}
        openSettings={() => setSimulatorSettingsOpen(true)}
        openIntake={() => setIntake(true)}
        openImport={() => setImportOpen(true)}
        openCreate={() => setCreate({ group: null, status: 'todo' })}
      />
      {(error || prError) && (
        <p role="alert" className="p-3 text-destructive">
          {error || prError}
        </p>
      )}
      <div
        className={
          view === 'cockpit'
            ? 'flex min-h-0 min-w-0 flex-1 overflow-hidden'
            : view === 'board'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4'
              : 'scrollbar-sleek min-h-0 flex-1 overflow-auto p-4'
        }
      >
        {data ? (
          view === 'board' ? (
            <WorkBoardKanban
              create={(group, status) => setCreate({ group, status })}
              data={data}
              query={query}
              calendar={calendar.state?.versions ?? []}
              visible={matching}
              open={openFromBoard}
              refresh={refresh}
            />
          ) : view === 'cockpit' ? (
            <>
              {!listCollapsed && (
                <WorkBoardCommandList
                  snapshot={data.snapshot}
                  refresh={refresh}
                  versions={versions}
                  version={version}
                  setVersion={setVersionFilter}
                  groups={groups}
                  decisionCount={decisions.length}
                  {...{ placePin, removePin }}
                  prs={data.prs}
                  decisionsOnly={decisionsOnly}
                  toggleDecisions={() => setDecisionsOnly(!decisionsOnly)}
                  history={history}
                  toggleHistory={() => setHistory(!history)}
                  selected={item?.id}
                  select={select}
                  move={move}
                  collapse={() => setListCollapsed(true)}
                />
              )}
              {item ? (
                <WorkBoardWorkbench
                  key={item.id}
                  data={data}
                  item={item}
                  otherDecisions={otherDecisions}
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
                  openSimulatorSettings={() => setSimulatorSettingsOpen(true)}
                  session={session}
                  selectSession={(key, focusChat) => {
                    if (focusChat) {
                      setFocusedChatWorkId(item.id)
                    }
                    setSessionKeys((current) => ({ ...current, [item.id]: key }))
                  }}
                  mountChat={mountChat}
                  refresh={refresh}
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
                      <Button size="sm" variant="outline" onClick={() => setIntake(true)}>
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
          ) : view === 'repositories' ? (
            <WorkBoardRepositoriesView repos={data.repos} query={query} refresh={refresh} />
          ) : (
            <WorkBoardWorkspacesView data={data} query={query} refresh={refresh} />
          )
        ) : (
          !error && t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
        )}
      </div>
      {briefOpen && (
        <WorkBoardDailyBriefDialog
          brief={brief}
          close={() => setBriefOpen(false)}
          viewVersion={viewVersion}
          openWork={(id) => viewVersion(null, id)}
          openSchedule={() => {
            setBriefOpen(false)
            setCalendarTab('schedule')
          }}
        />
      )}
      {calendarTab && (
        <WorkBoardReleaseCalendarDialog
          state={calendar.state}
          schedule={schedule}
          error={calendar.error}
          versions={versions}
          updated={calendar.updated}
          refresh={refresh}
          initialTab={calendarTab}
          close={() => setCalendarTab(undefined)}
          viewVersion={viewVersion}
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
      <WorkBoardEmbeddedChat
        container={chatContainer}
        focused={!!item && focusedChatWorkId === item.id}
        readOnly={item?.status === 'done' || item?.status === 'canceled'}
        session={cockpit && session?.kind === 'chat' ? session : undefined}
      />
      {simulatorSettingsOpen && data && (
        <WorkBoardSimulatorSettingsDialog
          settings={data.settings}
          close={() => setSimulatorSettingsOpen(false)}
          refresh={refresh}
        />
      )}
    </section>
  )
}
