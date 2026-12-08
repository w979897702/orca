import { NativeChatMessageList } from '@/components/native-chat/NativeChatMessageList'
import { NATIVE_CHAT_APPEARANCE_ROOT_CLASS } from '@/components/native-chat/appearance/native-chat-appearance-style'
import { useNativeChatStoreAppearanceStyle } from '@/components/native-chat/appearance/use-native-chat-store-appearance-style'
import { NativeChatEmptyState } from '@/components/native-chat/host-access/NativeChatEmptyState'
import { NativeChatLoadingCue } from '@/components/native-chat/host-access/NativeChatLoadingCue'
import { useNativeChatHostOutage } from '@/components/native-chat/host-access/use-native-chat-host-outage'
import { structuredAgentSessionReadFailureNotice } from '@/components/native-chat/messages/notices/structured-agent-session-read-failure-notice'
import {
  selectNativeChatViewState,
  structuredChatHistoryPhase
} from '@/components/native-chat/session/status/native-chat-view-state'
import { useStructuredAgentSession } from '@/components/native-chat/session/structured/use-structured-agent-session'
import { useStructuredChatLiveSession } from '@/components/native-chat/session/structured/use-structured-chat-live-session'
import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import { localChatTarget } from './work-board-session'

export default function WorkBoardHistoryChat({
  sessionId,
  agent,
  visible
}: {
  sessionId: string
  agent: AgentType
  visible: boolean
}) {
  const controller = useStructuredAgentSession({
    sessionId,
    agent,
    isVisible: visible,
    target: localChatTarget
  })
  const phase = structuredChatHistoryPhase({ lifecycle: null, transportEnabled: true }, controller)
  const outage = useNativeChatHostOutage(localChatTarget)
  const session = useStructuredChatLiveSession(controller, phase, sessionId, agent, !outage)
  const failure =
    controller.status === 'error'
      ? structuredAgentSessionReadFailureNotice(controller.readRefusal)
      : undefined
  const state = selectNativeChatViewState(session, { readRetries: !failure?.final })
  const appearance = useNativeChatStoreAppearanceStyle(undefined, visible)
  return (
    <div
      style={appearance}
      className={`${NATIVE_CHAT_APPEARANCE_ROOT_CLASS} flex h-full min-h-0 flex-col`}
    >
      {state.kind === 'ready' ? (
        <NativeChatMessageList
          session={session}
          journalItems={controller.journalItems}
          journalSubmissions={controller.submissions}
          journalLatestTurn={controller.latestTurn}
          settledTurns={controller.settledTurns}
          railOutline={controller.railOutline}
          isWorking={controller.isWorking}
          isVisible={visible}
          expandSignal={false}
          structuredAttachments
        />
      ) : state.kind === 'loading' ? (
        <NativeChatLoadingCue />
      ) : (
        <NativeChatEmptyState kind={state.kind} headline={failure?.text} agent={agent} />
      )}
    </div>
  )
}
