import type { ReactNode } from 'react'
import { MessageSquare, Plus } from 'lucide-react'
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
  coordinatorLabel
}: {
  session: WorkBoardSession
  agent?: string | null
  active: boolean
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
  return (
    <SessionTrigger value={workSessionKey(session)} active={active} title={title} hint={hint}>
      <TerminalTabLeadingIcon
        agent={provider}
        activityStatus={activityStatus}
        progress={programProgress}
        shell={terminal?.shellOverride}
        showUnreadActivity={false}
        isActive={active}
        identity={chat && !provider ? <AgentIcon agent={null} size={12} /> : undefined}
      />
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
  if (!item.orcaSessions?.length) {
    return children
  }
  const coordinatorLabel = t('workBoard.native.coordinator', 'Coordinator')
  const selected = session ? workSessionKey(session) : unboundCoordinator
  const sessions = [...item.orcaSessions].sort(
    (a, b) =>
      Number(workSessionKey(b) === item.orcaCoordinator) -
      Number(workSessionKey(a) === item.orcaCoordinator)
  )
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
          {sessions.map((s) => {
            const key = workSessionKey(s)
            const agent =
              agents.find((a) => a.key === key)?.agent ??
              activity?.workers.find((w) => w.sessionId === s.sessionId && w.kind === s.kind)?.agent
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
