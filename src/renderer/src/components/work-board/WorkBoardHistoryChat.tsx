import { useCallback } from 'react'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { NativeChatLinkClickContext } from '@/components/native-chat/links/actions/native-chat-link-click-context'
import { useNativeChatFileLinkContext } from '@/components/native-chat/links/actions/use-native-chat-file-link-context'
import { openNativeChatFileHref } from '@/components/native-chat/links/actions/use-native-chat-file-link-click'
import { showFileLinkUnresolvedToast } from '@/components/native-chat/links/actions/native-chat-file-link-toasts'
import { openMarkdownFileLinkWithSystemDefault } from '@/components/editor/markdown/link-routing/markdown-file-link-system-open'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { routeNativeChatHref } from '../../../../shared/native-chat/file-access/native-chat-href-routing'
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
  tabId,
  sessionId,
  agent,
  visible
}: {
  tabId: string
  sessionId: string
  agent: AgentType
  visible: boolean
}) {
  const context = useNativeChatFileLinkContext(tabId)
  const onLinkClick = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) => {
      const route = routeNativeChatHref(href)
      if (route.kind === 'file') {
        event.preventDefault()
        if (context) {
          openNativeChatFileHref(href, context, { openWithSystemDefault: 'required' })
        } else if (href && /^file:/i.test(href)) {
          // 本机历史会话可能已失去工作区目录，绝对文件 URI 仍能交给系统。
          void openMarkdownFileLinkWithSystemDefault(href, null)
        } else {
          showFileLinkUnresolvedToast(route.pathText)
        }
      } else if (route.kind === 'web' && /^https?:/i.test(route.url)) {
        event.preventDefault()
        void openSystemHttpLink(route.url)
      }
    },
    [context]
  )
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
        <NativeChatLinkClickContext value={onLinkClick}>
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
        </NativeChatLinkClickContext>
      ) : state.kind === 'loading' ? (
        <NativeChatLoadingCue />
      ) : (
        <NativeChatEmptyState kind={state.kind} headline={failure?.text} agent={agent} />
      )}
    </div>
  )
}
