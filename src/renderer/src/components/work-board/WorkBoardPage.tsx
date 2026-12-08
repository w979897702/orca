import { normalizeVersionKey } from '../../../../shared/work-items/release-calendar'
import { WorkBoardReleaseCalendarDialog } from './WorkBoardReleaseCalendarDialog'
import { boardVersions, useReleaseCalendar } from './work-board-release-calendar'
import { WorkBoardToolbar } from './WorkBoardToolbar'
import { useAppStore } from '@/store'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import {
  WorkBoardCommandList,
  groupCommandItems,
  visibleCommandItems
} from './WorkBoardCommandList'
import { Plus, Zap } from 'lucide-react'
import { WorkBoardSimulatorSettingsDialog } from './WorkBoardSimulatorSettingsDialog'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { loadBoard, type Item } from './work-board-rpc'
import { WorkBoardKanban } from './WorkBoardKanban'
import { WorkBoardQuickIntakeDialog } from './WorkBoardQuickIntakeDialog'
import { WorkBoardCreateDialog } from './WorkBoardCreateDialog'
import { WorkBoardEmbeddedChat } from './WorkBoardEmbeddedChat'
import { workSessionKey } from './work-board-session'
import { WorkBoardWorkbench, type WorkDescriptionDraft } from './WorkBoardWorkbench'
import { WorkBoardRepositoriesView } from './WorkBoardRepositoriesView'
import { WorkBoardWorkspacesView } from './WorkBoardEnvironment'

export type BoardData = Awaited<ReturnType<typeof loadBoard>>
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
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [versionFilter, setVersionFilter] = useState<string | null>(null)
  const [decisionsOnly, setDecisionsOnly] = useState(false)
  const [history, setHistory] = useState(false)
  const [listCollapsed, setListCollapsed] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, WorkDescriptionDraft>>({})
  const sidebarExpandedByUser = useRef(false)
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const firstStageRequest = useRef<string | null>(null)
  const [focusedChatWorkId, setFocusedChatWorkId] = useState<string>()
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
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++revision.current
    try {
      const next = await loadBoard()
      if (revision.current === seq) {
        setData(next)
        setError('')
      }
    } catch (e) {
      if (revision.current === seq) {
        setError(String(e))
      }
    }
  }, [])
  useEffect(() => {
    onReady()
  }, [onReady])
  useEffect(() => {
    if (!active) {
      return
    }
    void refresh()
    return installWindowVisibilityInterval({
      run: refresh,
      intervalMs: 15000,
      slowWhileUnfocused: true
    })
  }, [active, refresh])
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
  const needle = query.trim().toLowerCase()
  const matching = items.filter((i) =>
    [i.title, i.identifier, i.groupName, i.description, i.liveSummary]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  )
  const versions = boardVersions(items, calendar.state?.versions ?? [])
  const version = versions.some((v) => v.version === versionFilter) ? versionFilter : null
  const groups = groupCommandItems(
    version ? matching.filter((i) => normalizeVersionKey(i.groupName ?? '') === version) : matching
  )
  const visible = visibleCommandItems(groups, decisionsOnly, history)
  const item = visible.find((row) => row.id === selectedId) ?? visible[0]
  if (cockpit && data && item?.id !== selectedId) {
    select(item?.id)
  }
  const session =
    item?.orcaSessions?.find((s) => workSessionKey(s) === sessionKeys[item.id]) ??
    item?.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator)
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
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier =
      getShortcutPlatform() === 'darwin'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (
      !modifier ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented ||
      isEditableTarget(event.target) ||
      document.body.hasAttribute('data-modal-overlay-open') ||
      (event.target instanceof Element &&
        event.target.closest(
          '[role="dialog"], [role="menu"], [role="listbox"], [data-workspace-composer-root]'
        ))
    ) {
      return
    }
    if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') {
      return
    }
    if (move(event.code === 'BracketRight' ? 1 : -1)) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  useEffect(() => {
    if (!cockpit) {
      return
    }
    window.addEventListener('keydown', handleShortcut, true)
    return () => window.removeEventListener('keydown', handleShortcut, true)
  }, [cockpit])
  if (!active) {
    return null
  }
  const decisionIndex = groups.in_review.findIndex((row) => row.id === item?.id)
  const otherDecisions = groups.in_review.length - Number(decisionIndex !== -1)
  const decisionCount = items.filter(needsWorkDecision).length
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
        listCollapsed={listCollapsed}
        restoreList={() => setListCollapsed(false)}
        onExpandSidebar={() => (sidebarExpandedByUser.current = true)}
        loaded={!!data}
        refresh={refresh}
        openCalendar={() => setCalendarOpen(true)}
        openSettings={() => setSimulatorSettingsOpen(true)}
        openIntake={() => setIntake(true)}
        openCreate={() => setCreate({ group: null, status: 'todo' })}
      />
      {error && (
        <p role="alert" className="p-3 text-destructive">
          {error}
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
                  versions={versions}
                  version={version}
                  setVersion={setVersionFilter}
                  groups={groups}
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
                  nextDecision={() =>
                    select(groups.in_review[(decisionIndex + 1) % groups.in_review.length].id)
                  }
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
      {calendarOpen && (
        <WorkBoardReleaseCalendarDialog
          state={calendar.state}
          error={calendar.error}
          versions={versions}
          updated={calendar.updated}
          close={() => setCalendarOpen(false)}
          viewVersion={(key) => {
            setCalendarOpen(false)
            setQuery('')
            setDecisionsOnly(false)
            setVersionFilter(key)
            setHistory(true)
            setListCollapsed(false)
            setView('cockpit')
          }}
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
            setVersionFilter(null)
            setDecisionsOnly(false)
            select(workId)
            setView('cockpit')
            setIntake(false)
          }}
        />
      )}
      {create !== undefined && (
        <WorkBoardCreateDialog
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
