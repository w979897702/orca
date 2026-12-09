import { useEffect, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { resolveTerminalTabActivityStatus } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import { partitionWorkSessions, type SessionActivity } from './work-board-session-visibility'
import { ChevronDown, MessageSquare, Plus } from 'lucide-react'
import * as Tabs from 'radix-ui/tabs'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { getTabRootStateClasses } from '@/components/tab-bar/strip/drop-indicator'
import {
  TAB_CONTAINER_WIDTH_CLASSES,
  TAB_LABEL_WIDTH_CLASSES
} from '@/components/tab-bar/strip/tab-width-rules'
import { TerminalTabLeadingIcon } from '@/components/tab-bar/terminal-tabs/TerminalTabLeadingIcon'
import { useTerminalTabActivity } from '@/components/tab-bar/terminal-tabs/use-terminal-tab-activity'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useStructuredChatNaming } from '@/runtime/native-chat/naming/structured-conversation-name'
import { useAppStore } from '@/store'
import {
  chatPaneAddressTabId,
  chatPaneKey
} from '../../../../shared/agent-session/view/chat-pane-address'
import { agentTypeToIconAgent } from '../../../../shared/agent-status/presentation/agent-type-icon-agent'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import type { WorkActivity } from './WorkBoardCoordinator'
import { Action } from './work-board-actions'
import type { Choice, Item } from './work-board-rpc'
import { workChatTab, workSessionKey } from './work-board-session'

const unboundCoordinator = 'coordinator'

function SessionTrigger({
  value,
  active,
  title,
  hint = title,
  children
}: {
  value: string
  active: boolean
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <span
      data-tab-strip-slot={value}
      data-active-tab-dock={active ? '' : undefined}
      className={cn('flex h-pill', TAB_CONTAINER_WIDTH_CLASSES)}
    >
      <Tabs.Trigger
        value={value}
        title={hint}
        aria-label={hint}
        className={cn(
          'flex w-full cursor-pointer select-none items-center px-2 text-left text-xs',
          getTabRootStateClasses(active)
        )}
      >
        {children}
        <span className={TAB_LABEL_WIDTH_CLASSES}>{title}</span>
      </Tabs.Trigger>
    </span>
  )
}

function SessionTab({
  session,
  agent,
  active,
  coordinatorLabel,
  menu
}: {
  session: WorkBoardSession
  agent?: string | null
  active: boolean
  menu?: { description: string; select: () => void }
  coordinatorLabel?: string
}) {
  const { sessionId, worktreeId, kind } = session
  const chat = kind === 'chat'
  const chatTab = useAppStore((s) => (chat ? workChatTab(s, session) : undefined))
  const terminal = useAppStore((s) =>
    chat ? undefined : s.tabsByWorktree[worktreeId]?.find((tab) => tab.id === sessionId)
  )
  const liveAgent = useAppStore((s) =>
    chat ? s.agentStatusByPaneKey.get(chatPaneKey(sessionId))?.agentType : undefined
  )
  const provider = agentTypeToIconAgent(
    liveAgent ?? chatTab?.agentSessionAgent ?? agent ?? terminal?.launchAgent
  )
  const naming = useStructuredChatNaming('local', chat ? sessionId : undefined)
  const { activityStatus, programProgress } = useTerminalTabActivity({
    id: chat ? chatPaneAddressTabId(sessionId) : sessionId,
    title: terminal?.title ?? session.title,
    launchAgent: terminal?.launchAgent
  })
  const savedName =
    (naming.userNamed ? naming.name : (chatTab?.customLabel ?? naming.name)) ??
    terminal?.customTitle
  const defaultTitle =
    session.title === `Gemini 聊天 · ${sessionId.slice(0, 8)}` ||
    session.title === `${chat ? '聊天' : '终端'} · ${sessionId.slice(0, 8)}`
  const title = savedName ?? (coordinatorLabel && defaultTitle ? coordinatorLabel : session.title)
  const hint =
    coordinatorLabel && title !== coordinatorLabel ? `${coordinatorLabel} · ${title}` : title
  const icon = (
    <TerminalTabLeadingIcon
      agent={provider}
      activityStatus={activityStatus}
      progress={programProgress}
      shell={terminal?.shellOverride}
      showUnreadActivity={false}
      isActive={active}
      identity={chat && !provider ? <AgentIcon agent={null} size={12} /> : undefined}
    />
  )
  if (menu) {
    return (
      <DropdownMenuItem onSelect={menu.select} title={title}>
        {icon}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{menu.description}</span>
      </DropdownMenuItem>
    )
  }
  return (
    <SessionTrigger value={workSessionKey(session)} active={active} title={title} hint={hint}>
      {icon}
    </SessionTrigger>
  )
}

export function WorkBoardSessionTabBar({
  item,
  session,
  agents,
  activity,
  showCoordinatorPlaceholder,
  selectSession,
  createSession,
  children
}: {
  item: Item
  session?: WorkBoardSession
  agents: Choice[]
  activity?: WorkActivity
  showCoordinatorPlaceholder: boolean
  selectSession: (key?: string) => void
  createSession?: () => Promise<void>
  children: ReactNode
}) {
  const t = useTranslate()
  const [now, setNow] = useState(Date.now)
  const coordinatorLabel = t('workBoard.native.coordinator', 'Coordinator')
  const selected = session ? workSessionKey(session) : unboundCoordinator
  const live = new Map<string, SessionActivity>()
  const sessions = item.orcaSessions
  const statuses = useAppStore(
    useShallow((state) =>
      sessions?.map((s) => {
        const id = s.kind === 'chat' ? chatPaneAddressTabId(s.sessionId) : s.sessionId
        const tab =
          s.kind === 'terminal' && state.tabsByWorktree[s.worktreeId]?.find((t) => t.id === id)
        return resolveTerminalTabActivityStatus({
          tab: tab || { id, title: s.title },
          agentStatusByPaneKey: state.agentStatusByPaneKey,
          agentStatusEpoch: state.agentStatusEpoch,
          runtimePaneTitlesByTabId: state.runtimePaneTitlesByTabId,
          ptyIdsByTabId: state.ptyIdsByTabId,
          paneForegroundAgentByPaneKey: state.paneForegroundAgentByPaneKey,
          terminalLayout: state.terminalLayoutsByTabId[id]
        })
      })
    )
  )
  const times = useAppStore(
    useShallow((state) =>
      sessions?.map((s) => {
        const id = s.kind === 'chat' ? chatPaneAddressTabId(s.sessionId) : s.sessionId
        let at = 0
        for (const key of state.agentStatusByPaneKey.keysForTab(id)) {
          const row = state.agentStatusByPaneKey.get(key)
          if (row && !row.connectionId) {
            const stamp =
              s.kind === 'chat'
                ? (row.turnEndedAt ?? row.turnStartedAt)
                : (row.evidenceObservedAt ?? row.updatedAt)
            at = Math.max(at, stamp ?? 0)
          }
        }
        return at
      })
    )
  )
  const workers = new Map(activity?.workers.map((w) => [`orca:${w.kind}:${w.sessionId}`, w]))
  const providers = new Map(agents.map((a) => [a.key, a.agent]))
  sessions?.forEach((s, i) => {
    const key = workSessionKey(s)
    const worker = workers.get(key)
    live.set(key, {
      status: statuses?.[i] ?? 'inactive',
      workerState: worker?.state,
      updatedAt: Math.max(times?.[i] ?? 0, worker?.updatedAt ?? 0)
    })
  })
  const { visibleSessions, hiddenSessions, hasExpiringSession } = partitionWorkSessions(
    item.orcaSessions ?? [],
    item.orcaCoordinator,
    selected,
    live,
    now
  )
  useEffect(() => {
    if (!hasExpiringSession) {
      return
    }
    return installWindowVisibilityInterval({ run: () => setNow(Date.now()), intervalMs: 60_000 })
  }, [hasExpiringSession])
  if (!item.orcaSessions?.length) {
    return children
  }
  return (
    <Tabs.Root
      value={selected}
      onValueChange={(key) => selectSession(key === unboundCoordinator ? undefined : key)}
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <div className="flex h-(--workspace-tab-row-height) shrink-0 items-center border-b border-sidebar-border bg-(--tab-active-base)">
        <Tabs.List
          aria-label={t('workBoard.native.sessions', 'Sessions')}
          data-work-session-strip=""
          className="scrollbar-none flex h-full min-w-0 items-center gap-tab-strip-gap overflow-x-auto overflow-y-hidden px-tab-strip-inset"
        >
          {showCoordinatorPlaceholder && (
            <SessionTrigger value={unboundCoordinator} active={!session} title={coordinatorLabel}>
              <MessageSquare className="mr-1 size-3 shrink-0" />
            </SessionTrigger>
          )}
          {visibleSessions.map((s) => {
            const key = workSessionKey(s)
            const agent = providers.get(key) ?? workers.get(key)?.agent
            return (
              <SessionTab
                key={key}
                session={s}
                agent={agent}
                active={key === selected}
                coordinatorLabel={key === item.orcaCoordinator ? coordinatorLabel : undefined}
              />
            )
          })}
        </Tabs.List>
        {hiddenSessions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="ghost-muted" className="h-pill shrink-0">
                {t('workBoard.native.collapsedSessions', 'Collapsed ({{count}})', {
                  count: hiddenSessions.length
                })}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 max-w-xs">
              {hiddenSessions.map(({ session: hidden, updatedAt }) => {
                const key = workSessionKey(hidden)
                return (
                  <SessionTab
                    key={key}
                    session={hidden}
                    active={false}
                    agent={providers.get(key) ?? workers.get(key)?.agent}
                    menu={{
                      select: () => selectSession(key),
                      description: updatedAt
                        ? formatUiRelativeTime(updatedAt - now)
                        : t('workBoard.native.history', 'History')
                    }}
                  />
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {createSession && (
          <Action
            size="icon-sm"
            variant="ghost-muted"
            className="mr-tab-strip-inset size-pill shrink-0"
            title={t('workBoard.native.newLinkedSession', 'New linked session')}
            run={createSession}
          >
            <Plus className="size-3.5" />
          </Action>
        )}
      </div>
      <Tabs.Content value={selected} className="min-h-0 min-w-0 flex-1">
        {children}
      </Tabs.Content>
    </Tabs.Root>
  )
}
