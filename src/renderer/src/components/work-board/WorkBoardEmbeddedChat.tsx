import { useAppStoreFields } from '@/store/use-app-store-keys'
import { Activity, Suspense, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { NativeChatComposerEditorOwner } from '@/components/native-chat/composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '@/components/native-chat/host-access/native-chat-host-outage-owner'
import { NativeChatPaneLifetime } from '@/components/native-chat/pane/ownership/native-chat-pane-lifetime'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import { NativeChatWorkBoardContext } from '@/components/native-chat/links/actions/native-chat-link-click-context'
import { ActivityPortalContainer } from '@/components/ui/activity-portal-container'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { workTabFields, prepareWorkChat, workChatTab, localChatTarget } from './work-board-session'

const WorkBoardHistoryChat = lazyWithRetry(() => import('./WorkBoardHistoryChat'))
const NativeChatView = lazyWithRetry(() => import('@/components/native-chat/NativeChatView'))

function LoadingChat() {
  return (
    <div className="grid h-full place-items-center text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
    </div>
  )
}

function ChatSlot({
  session,
  visible,
  focused,
  readOnly,
  container
}: {
  session: WorkBoardSession
  focused: boolean
  readOnly: boolean
  visible: boolean
  container: HTMLElement
}) {
  const t = useTranslate()
  const tab = useAppStoreFields(workTabFields, (state) => workChatTab(state, session))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { worktreeId, sessionId } = session
  // 清理项目后旧标签页已不存在，历史视图只需要会话记录。
  const historyAgent = readOnly ? (session.agent ?? tab?.agentSessionAgent) : undefined
  useEffect(() => {
    if (!visible || readOnly || tab?.agentSessionAgent) {
      return
    }
    const abort = new AbortController()
    void prepareWorkChat(session, abort.signal).catch((reason) => {
      if (!abort.signal.aborted) {
        setError(String(reason))
      }
    })
    return () => abort.abort()
  }, [visible, readOnly, tab?.agentSessionAgent, session, attempt])
  if (!historyAgent && !tab?.agentSessionAgent) {
    if (!visible) {
      return null
    }
    return error ? (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setError('')
            setAttempt((n) => n + 1)
          }}
        >
          {t('common.retry', 'Retry')}
        </Button>
      </div>
    ) : (
      <LoadingChat />
    )
  }
  const tabId = tab?.id ?? sessionId
  const conversation = `local:${sessionId}`
  return (
    <NativeChatViewTabContext value={{ tabId, worktreeId, conversation }}>
      <NativeChatPaneLifetime conversationKey={conversation} isVisible={visible}>
        <NativeChatHostOutageOwner target={localChatTarget}>
          <NativeChatComposerEditorOwner>
            <ActivityPortalContainer visible={visible} parent={container}>
              <Activity mode={visible ? 'visible' : 'hidden'}>
                <Suspense fallback={<LoadingChat />}>
                  {historyAgent ? (
                    <WorkBoardHistoryChat
                      tabId={tabId}
                      sessionId={sessionId}
                      agent={historyAgent}
                      visible={visible}
                    />
                  ) : tab?.agentSessionAgent ? (
                    <NativeChatWorkBoardContext value={true}>
                      <NativeChatView
                        mode="structured"
                        tabId={tabId}
                        groupId={tab.groupId}
                        sessionId={sessionId}
                        agent={tab.agentSessionAgent}
                        target={localChatTarget}
                        isVisible={visible}
                        isFocusedGroup={visible && focused}
                      />
                    </NativeChatWorkBoardContext>
                  ) : null}
                </Suspense>
              </Activity>
            </ActivityPortalContainer>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}

export function useWorkBoardChatContainer() {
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
  return { chatContainer, mountChat }
}

export function WorkBoardEmbeddedChat({
  container,
  focused,
  readOnly,
  session
}: {
  container: HTMLElement
  focused: boolean
  readOnly: boolean
  session?: WorkBoardSession
}) {
  const [recent, setRecent] = useState<{ session: WorkBoardSession; readOnly: boolean }[]>([])
  if (
    session &&
    (recent[0]?.session.sessionId !== session.sessionId ||
      recent[0]?.readOnly !== readOnly ||
      recent[0]?.session.worktreeId !== session.worktreeId ||
      recent[0]?.session.agent !== session.agent)
  ) {
    setRecent(
      [
        { session, readOnly },
        ...recent.filter((s) => s.session.sessionId !== session.sessionId)
      ].slice(0, 3)
    )
  }
  // 工作台切换 Work 时共用 portal 宿主，最近三个聊天保留草稿与阅读位置。
  return createPortal(
    recent.map(({ session: s, readOnly: history }) => (
      <ChatSlot
        key={s.sessionId}
        session={s}
        container={container}
        readOnly={history}
        focused={focused}
        visible={s.sessionId === session?.sessionId}
      />
    )),
    container
  )
}
