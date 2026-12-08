import { Activity, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { NativeChatComposerEditorOwner } from '@/components/native-chat/composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '@/components/native-chat/host-access/native-chat-host-outage-owner'
import { NativeChatPaneLifetime } from '@/components/native-chat/pane/ownership/native-chat-pane-lifetime'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import { ActivityPortalContainer } from '@/components/ui/activity-portal-container'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { prepareWorkChat, workChatTab, localChatTarget } from './work-board-session'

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
  container
}: {
  session: WorkBoardSession
  visible: boolean
  container: HTMLElement
}) {
  const t = useTranslate()
  const tab = useAppStore((state) => workChatTab(state, session))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { worktreeId, sessionId } = session
  useEffect(() => {
    if (!visible || tab?.agentSessionAgent) {
      return
    }
    const abort = new AbortController()
    void prepareWorkChat(session, abort.signal).catch((reason) => {
      if (!abort.signal.aborted) {
        setError(String(reason))
      }
    })
    return () => abort.abort()
  }, [visible, tab?.agentSessionAgent, session, attempt])
  if (!tab?.agentSessionAgent) {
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
  const conversation = `local:${sessionId}`
  return (
    <NativeChatViewTabContext value={{ tabId: tab.id, worktreeId, conversation }}>
      <NativeChatPaneLifetime conversationKey={conversation} isVisible={visible}>
        <NativeChatHostOutageOwner target={localChatTarget}>
          <NativeChatComposerEditorOwner>
            <ActivityPortalContainer visible={visible} parent={container}>
              <Activity mode={visible ? 'visible' : 'hidden'}>
                <Suspense fallback={<LoadingChat />}>
                  <NativeChatView
                    mode="structured"
                    tabId={tab.id}
                    groupId={tab.groupId}
                    sessionId={sessionId}
                    agent={tab.agentSessionAgent}
                    target={localChatTarget}
                    isVisible={visible}
                    isFocusedGroup={visible}
                  />
                </Suspense>
              </Activity>
            </ActivityPortalContainer>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}

export function WorkBoardEmbeddedChat({
  container,
  session
}: {
  container: HTMLElement
  session?: WorkBoardSession
}) {
  const [recent, setRecent] = useState<WorkBoardSession[]>([])
  if (session && recent[0]?.sessionId !== session.sessionId) {
    setRecent([session, ...recent.filter((s) => s.sessionId !== session.sessionId)].slice(0, 2))
  }
  // 稳定的 portal 宿主随弹层移入移出，保留两个会话的编辑器与阅读位置。
  return createPortal(
    recent.map((s) => (
      <ChatSlot
        key={s.sessionId}
        session={s}
        container={container}
        visible={s.sessionId === session?.sessionId}
      />
    )),
    container
  )
}
