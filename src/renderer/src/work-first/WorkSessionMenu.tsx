import { History } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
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
    <DropdownMenuItem onSelect={() => focusSession(item.id, key, s, location)}>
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
  const label = t('workFirst.sessions', 'Linked and past sessions')
  return (
    menu &&
    createPortal(
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            setRows(collect(props.item, workspace))
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" title={label} aria-label={label}>
            <History />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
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
