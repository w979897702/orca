import { Smartphone } from 'lucide-react'
import { WorkBoardSimulatorSettingsDialog } from './WorkBoardSimulatorSettingsDialog'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { boardRpc, type Item } from './work-board-rpc'
import { WorkBoardKanban } from './WorkBoardKanban'
import { WorkItemDetailDialog, WorkBoardCreateDialog } from './WorkItemDetailDialog'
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

  const [view, setView] = useState('board'),
    [query, setQuery] = useState(''),
    [selected, setSelected] = useState<string>(),
    [create, setCreate] = useState<{ group: string | null; status: Item['status'] }>()
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const [simulatorSettingsOpen, setSimulatorSettingsOpen] = useState(false)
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
  const item = data?.snapshot.items.find((i) => i.id === selected)
  return (
    <section
      aria-label={t('workBoard.native.taskCenter', 'Task Center')}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <header className={`${item ? 'hidden ' : 'flex '}flex-wrap items-center gap-2 border-b p-3`}>
        <h1 className="mr-2 font-semibold">{t('workBoard.native.taskCenter', 'Task Center')}</h1>
        {Object.entries({
          board: t('workBoard.native.board', 'Board'),
          repositories: t('workBoard.native.repositories', 'Repositories'),
          workspaces: t('workBoard.native.workspaces', 'Workspaces')
        }).map(([v, label]) => (
          <Button
            key={label}
            size="sm"
            aria-pressed={v === view}
            variant={v === view ? 'secondary' : 'ghost'}
            onClick={() => {
              setView(v)
              setQuery('')
            }}
          >
            {label}
          </Button>
        ))}
        <Input
          aria-label={t('workBoard.native.search', 'Search')}
          placeholder={t('workBoard.native.search', 'Search')}
          className="ml-auto w-44"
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
        <Action run={refresh}>{t('workBoard.native.refresh', 'Refresh')}</Action>
        <Button size="sm" onClick={() => setCreate({ group: null, status: 'todo' })}>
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
          item
            ? 'hidden'
            : view === 'board'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-4'
              : 'scrollbar-sleek min-h-0 flex-1 overflow-auto p-4'
        }
      >
        {data ? (
          view === 'board' ? (
            <WorkBoardKanban
              create={(group, status) => setCreate({ group, status })}
              data={data}
              query={query}
              open={setSelected}
              refresh={refresh}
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
          openSimulatorSettings={() => setSimulatorSettingsOpen(true)}
          close={() => setSelected(undefined)}
          refresh={refresh}
        />
      )}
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
