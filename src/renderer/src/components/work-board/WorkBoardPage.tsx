import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { WorkBoardDecisionInbox } from './WorkBoardDecisionInbox'
import { PanelLeftClose, PanelLeftOpen, Plus, Zap, RefreshCw, Smartphone } from 'lucide-react'
import { WorkBoardSimulatorSettingsDialog } from './WorkBoardSimulatorSettingsDialog'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { boardRpc, type Item } from './work-board-rpc'
import { WorkBoardKanban } from './WorkBoardKanban'
import { WorkBoardQuickIntakeDialog } from './WorkBoardQuickIntakeDialog'
import { WorkBoardCreateDialog } from './WorkBoardCreateDialog'
import { WorkBoardEmbeddedChat } from './WorkBoardEmbeddedChat'
import { workSessionKey } from './work-board-session'
import { WorkItemDetailDialog } from './WorkItemDetailDialog'
import { WorkBoardRepositoriesView } from './WorkBoardRepositoriesView'
import { WorkBoardWorkspacesView } from './WorkBoardEnvironment'
import { Action } from './work-board-actions'

async function loadBoard() {
  const [snapshot, spaces, repos, settings] = await Promise.all([
    boardRpc('list'),
    boardRpc('workspace.list'),
    boardRpc('repositories.list'),
    boardRpc('settings')
  ])
  return { snapshot, spaces: [...spaces.active, ...spaces.archived], repos, settings }
}
export type BoardData = Awaited<ReturnType<typeof loadBoard>>
export default function WorkBoardPage({
  active,
  onReady
}: {
  active: boolean
  onReady: () => void
}) {
  const t = useTranslate()
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const sidebarLabel = sidebarOpen
    ? t('workBoard.inbox.collapseSidebar', 'Collapse sidebar')
    : t('workBoard.inbox.expandSidebar', 'Expand sidebar')

  const [view, setView] = useState('board'),
    [query, setQuery] = useState(''),
    [selection, setSelection] = useState<{
      workId: string
      sessionKey?: string
    }>(),
    [create, setCreate] = useState<{ group: string | null; status: Item['status'] }>()
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const firstStageRequest = useRef<string | null>(null)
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
  if (!active) {
    return null
  }
  const decisions = data?.snapshot.items.filter(needsWorkDecision) ?? []
  const item = data?.snapshot.items.find((i) => i.id === selection?.workId)
  const session =
    item?.orcaSessions?.find((s) => workSessionKey(s) === selection?.sessionKey) ??
    item?.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator)
  return (
    <section
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={sidebarLabel}
              aria-expanded={sidebarOpen}
              onClick={toggleSidebar}
            >
              {sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{sidebarLabel}</TooltipContent>
        </Tooltip>
        <Tabs
          value={view}
          onValueChange={(v) => {
            setView(v)
            setQuery('')
          }}
        >
          <TabsList size="segmented">
            {Object.entries({
              board: t('workBoard.native.board', 'Board'),
              inbox: t('workBoard.inbox.title', 'Decision inbox'),
              repositories: t('workBoard.native.repositories', 'Repositories'),
              workspaces: t('workBoard.native.workspaces', 'Workspaces')
            }).map(([v, label]) => (
              <TabsTrigger key={v} value={v}>
                {label}
                {v === 'inbox' && decisions.length > 0 && (
                  <Badge variant="warning">{decisions.length}</Badge>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          density="compact"
          aria-label={t('workBoard.native.search', 'Search')}
          placeholder={
            view === 'board' || view === 'inbox'
              ? t('workBoard.native.searchBoard', 'Search ID, title, group…')
              : t('workBoard.native.search', 'Search')
          }
          className="ml-auto w-48 min-w-12 shrink"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={!data}
          onClick={() => setSimulatorSettingsOpen(true)}
        >
          <Smartphone />
          {t('workBoard.native.simulators', 'Simulators')}
        </Button>
        <Action
          run={refresh}
          size="icon-sm"
          variant="ghost"
          title={t('workBoard.native.refresh', 'Refresh')}
        >
          <RefreshCw />
        </Action>
        <Button size="toolbar" variant="outline" disabled={!data} onClick={() => setIntake(true)}>
          <Zap />
          {t('workBoard.intake.title', 'Quick intake')}
        </Button>
        <Button size="toolbar" onClick={() => setCreate({ group: null, status: 'todo' })}>
          <Plus />
          {t('workBoard.native.newWork', 'New Work')}
        </Button>
      </header>
      {error && (
        <p role="alert" className="p-3 text-destructive">
          {error}
        </p>
      )}
      <div
        className={
          view === 'board'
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
              open={(workId) => setSelection({ workId })}
              refresh={refresh}
            />
          ) : view === 'inbox' ? (
            <WorkBoardDecisionInbox
              items={decisions}
              query={query}
              open={(workId) => setSelection({ workId })}
              refresh={refresh}
              back={() => {
                setView('board')
                setQuery('')
              }}
            />
          ) : view === 'repositories' ? (
            <WorkBoardRepositoriesView repos={data.repos} query={query} refresh={refresh} />
          ) : (
            <WorkBoardWorkspacesView data={data} query={query} refresh={refresh} />
          )
        ) : (
          !error && t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
        )}
      </div>
      {data && intake && (
        <WorkBoardQuickIntakeDialog
          repos={data.repos}
          close={() => setIntake(false)}
          open={async (workId, startFirst) => {
            setIntake(false)
            firstStageRequest.current = startFirst ? workId : null
            setSelection({ workId })
            await refresh()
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
      {data && item && (
        <WorkItemDetailDialog
          key={item.id}
          data={data}
          item={item}
          takeFirstStageRequest={() => {
            if (firstStageRequest.current !== item.id) {
              return false
            }
            firstStageRequest.current = null
            return true
          }}
          openSimulatorSettings={() => setSimulatorSettingsOpen(true)}
          session={session}
          selectSession={(sessionKey) =>
            setSelection((current) =>
              current?.workId === item.id ? { ...current, sessionKey } : current
            )
          }
          mountChat={mountChat}
          close={() => {
            setSelection(undefined)
            void refresh()
          }}
          refresh={refresh}
        />
      )}
      <WorkBoardEmbeddedChat
        container={chatContainer}
        session={session?.kind === 'chat' ? session : undefined}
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
