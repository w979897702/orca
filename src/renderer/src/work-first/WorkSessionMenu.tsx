import {
  collectTabPtyIds,
  RUNNING_CLOSE_PROBE_TIMEOUT_MS
} from '@/components/terminal/tab-lifecycle/terminal-close-ptys'
import { probePtyRunningWork } from '@/components/terminal/tab-lifecycle/pty-running-work-probe'
import { toast } from 'sonner'
import { isTabOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import {
  closeWorkSession,
  workSessionTab,
  openWorkBoardSession
} from '@/components/work-board/work-board-session'
import { readWorkBoardActivity } from '@/components/work-board/work-board-activity'
import { workSessionStatus } from '@/components/work-board/use-work-session-activity'
import { History, ListX } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { useAppStore } from '@/store'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import type { Item } from '@/components/work-board/work-board-rpc'
import { workAgentName, type WorkActivity } from '@/components/work-board/WorkBoardCoordinator'
import {
  byRecentSessionActivity,
  workSessionKey,
  type WorkBoardSession
} from '../../../shared/work-items/work-board-session'
import { locateWork, tabBelongsTo, type WorkLocation } from './work-tab-memory'
import { useWorkShell } from './WorkFirstShell'

export type MenuProps = {
  item: Item
  activity?: WorkActivity
  focusSession: (id: string, key: string, target: WorkBoardSession, location: WorkLocation) => void
}
type Row = { id: string; session: WorkBoardSession; location: WorkLocation; worker?: boolean }
function collect(item: Item, workspace: string) {
  const rows = new Map<string, Row>()
  const trees = new Set([workspace, ...(item.orcaWorktreeIds ?? [])])
  function add(session: WorkBoardSession, location: WorkLocation, worker = false) {
    const { worktreeId, kind, sessionId } = session
    trees.add(worktreeId)
    const id = JSON.stringify([location.host, worktreeId, kind, sessionId])
    const prev = rows.get(id)
    if (prev) {
      session = {
        ...session,
        ...prev.session,
        updatedAt:
          byRecentSessionActivity(prev.session, session) > 0
            ? session.updatedAt
            : prev.session.updatedAt
      }
    }
    rows.set(id, { id, session, location, worker: worker || prev?.worker })
  }
  for (const s of item.orcaSessions ?? []) {
    add(s, locateWork(item.id, s.worktreeId), !!s.dispatchId)
  }
  const state = useAppStore.getState()
  for (const worktreeId of trees) {
    const location = locateWork(item.id, worktreeId)
    for (const tab of state.unifiedTabsByWorktree[worktreeId] ?? []) {
      if (
        (tab.contentType !== 'terminal' && tab.contentType !== 'agent-session') ||
        !tabBelongsTo(tab, location)
      ) {
        continue
      }
      add(
        {
          kind: tab.contentType === 'terminal' ? 'terminal' : 'chat',
          worktreeId,
          sessionId: tab.entityId,
          title: tab.customLabel || tab.label,
          agent: tab.agentSessionAgent,
          updatedAt: new Date(tab.lastFocusedAt ?? tab.createdAt).toISOString()
        },
        { ...location, tabId: tab.id, groupId: tab.groupId }
      )
    }
  }
  return [...rows.values()].sort(
    (a, b) => byRecentSessionActivity(a.session, b.session) || a.id.localeCompare(b.id)
  )
}
function canClear(row: Row, workspace: string, item: Item, activity?: WorkActivity) {
  const { session, location } = row
  const key = workSessionKey(session)
  if (
    !session.dispatchId ||
    session.worktreeId !== workspace ||
    location.host !== 'local' ||
    !location.tabId ||
    key === item.orcaCoordinator ||
    session.running ||
    session.waiting ||
    item.waitingPrompts?.some((p) => workSessionKey(p) === key)
  ) {
    return false
  }
  const workers = activity?.workers.filter(
    (w) =>
      w.worktreeId === workspace && w.kind === session.kind && w.sessionId === session.sessionId
  )
  if (
    !workers?.some((w) => w.dispatchId === session.dispatchId) ||
    workers.some((w) => w.state !== 'completed' || w.running || w.waiting || w.pending)
  ) {
    return false
  }
  const state = useAppStore.getState()
  const tab = workSessionTab(state, session)
  if (
    !tab ||
    tab.id !== location.tabId ||
    tab.isPinned ||
    !isTabOwnedByThisWindow(workspace, tab.id, location.host)
  ) {
    return false
  }
  if (session.kind === 'terminal' && collectTabPtyIds(state, session.sessionId).length > 1) {
    return false
  }
  const status = workSessionStatus(state, session)
  return status === 'inactive' || status === 'done' || status === 'active'
}

function SessionEntry({ row, item, focusSession, activity }: MenuProps & { row: Row }) {
  const { location, session: s, worker } = row
  const tree = useWorktreeById(s.worktreeId, location.host ?? undefined)
  const t = useTranslate()
  const key = workSessionKey(s)
  const waiting =
    s.waiting ||
    (s.dispatchId && activity?.workers.some((w) => w.dispatchId === s.dispatchId && w.waiting)) ||
    item.waitingPrompts?.some((p) => p.worktreeId === s.worktreeId && workSessionKey(p) === key)
  const role =
    key === item.orcaCoordinator
      ? t('workFirst.coordinator', 'Coordinator')
      : worker
        ? t('workFirst.worker', 'Worker')
        : null
  const kind =
    s.kind === 'terminal' ? t('workFirst.terminal', 'Terminal') : t('workFirst.chat', 'Chat')
  const status = waiting
    ? t('workFirst.waiting', 'Waiting for you')
    : s.running
      ? t('workFirst.running', 'Running')
      : null
  const subtitle = [
    role,
    workAgentName(s.agent) || kind,
    tree?.displayName || tree?.branch || s.worktreeId.split('/').at(-1),
    status
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <DropdownMenuItem
      onSelect={() => {
        if (s.kind === 'terminal' && s.dispatchId && !location.tabId) {
          void openWorkBoardSession(s).catch((error) => toast.error(String(error)))
        } else {
          focusSession(item.id, key, s, location)
        }
      }}
    >
      <span className="flex min-w-0 flex-col">
        <span className="truncate" title={s.title}>
          {s.title || kind}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={subtitle}>
          {subtitle}
        </span>
      </span>
    </DropdownMenuItem>
  )
}
export function WorkSessionMenu({ workspace, ...props }: MenuProps & { workspace: string }) {
  const t = useTranslate()
  const { menu } = useWorkShell()
  const [rows, setRows] = useState<Row[]>([])
  const { item, activity } = props
  const candidates = rows.filter((row) => canClear(row, workspace, item, activity))
  async function clearCompleted() {
    if (!item.orcaCoordinator) {
      return
    }
    // Worker 已回报后，原终端可能已被复用。仅清理确认没有子进程的终端。
    const ptys = candidates.flatMap(({ session }) =>
      session.kind === 'terminal' ? collectTabPtyIds(useAppStore.getState(), session.sessionId) : []
    )
    const probes = await probePtyRunningWork(ptys, { timeoutMs: RUNNING_CLOSE_PROBE_TIMEOUT_MS })
    const idle = new Set(probes.filter((p) => p.verdict === 'exited').map((p) => p.ptyId))
    const latest = await readWorkBoardActivity(item.orcaCoordinator)
    for (const row of candidates) {
      const canClose = () =>
        useAppStore.getState().workBoardHostedWorktreeId === workspace &&
        canClear(row, workspace, item, latest) &&
        (row.session.kind !== 'terminal' ||
          collectTabPtyIds(useAppStore.getState(), row.session.sessionId).every((id) =>
            idle.has(id)
          ))
      if (canClose()) {
        await closeWorkSession(item, row.session, undefined, canClose)
      }
    }
  }
  const label = t('workFirst.sessions', 'Linked and past sessions')
  return (
    menu &&
    createPortal(
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            setRows(collect(props.item, workspace))
          } else {
            setRows([])
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" title={label} aria-label={label}>
            <History />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-work-popup="" align="end" className="w-72">
          <DropdownMenuItem
            disabled={!candidates.length}
            onSelect={() => void clearCompleted().catch((error) => toast.error(String(error)))}
          >
            <ListX />
            {t('workFirst.clearWorkers', 'Close completed worker tabs')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {rows.length ? (
            rows.map((row) => <SessionEntry key={row.id} row={row} {...props} />)
          ) : (
            <DropdownMenuItem disabled>
              {t('workBoard.native.noSessions', 'No linked sessions')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>,
      menu
    )
  )
}
