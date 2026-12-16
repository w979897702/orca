import { ChatAssistContext } from '../../composer/editor/use-chat-assist'
import { useMemo } from 'react'
import type { RefObject } from 'react'
import { BotServerOutageCard } from '@/components/bots/BotServerOutageCard'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { NativeChatComposer } from '../../composer/NativeChatComposer'
import type { NativeChatComposerHandle } from '../../composer/native-chat-composer-types'
import { NativeChatInstallSlot } from '../../host-access/NativeChatInstallSlot'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import { NativeChatDockStandaloneJoinedCardSlot } from './native-chat-dock-joined-card'

type ComposerProps = Parameters<typeof NativeChatComposer>[0]

/** Bottom of a structured chat's dock: standalone joined card (when no joinable surface is shown),
 *  bot server outage recovery, agent install slot, and the chat composer. */
export function NativeChatStructuredDockFooter({
  assist,
  pane,
  paneKey,
  composerRef,
  composerShown,
  botServerDown,
  hostOutage,
  install,
  setupFailedInCard,
  composerStopControls,
  steerHead,
  transport,
  notices,
  messages
}: {
  assist: {
    workspaceId?: string | null
    controller: { epoch?: string | null; isWorking: boolean; prompts: readonly unknown[] }
    writable: boolean
    personal: boolean
  }
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  paneKey: string
  composerRef: RefObject<NativeChatComposerHandle | null>
  composerShown: boolean
  botServerDown: boolean
  hostOutage: Parameters<typeof BotServerOutageCard>[0]['outage'] | null
  install: Parameters<typeof NativeChatInstallSlot>[0]['install'] & {
    unavailableHint?: string
  }
  setupFailedInCard: boolean
  composerStopControls: Partial<ComposerProps>
  steerHead: ComposerProps['steerHead']
  transport: ComposerProps['structuredTransport']
  notices: ComposerProps['notices']
  messages: NonNullable<ComposerProps['recallSource']>['messages']
}): React.JSX.Element {
  const { workspaceId, controller, personal } = assist
  const { epoch } = controller
  const writable =
    assist.writable && !controller.isWorking && !controller.prompts.length && !steerHead
  const { sessionId, tabId, agent, isVisible, isFocusedGroup } = pane
  const latest = messages.at(-1)
  const target = useMemo(
    () =>
      workspaceId && epoch && isVisible && isFocusedGroup
        ? {
            workspaceId,
            epoch,
            writable,
            sessionId,
            tabId,
            latest,
            antigravity: agent === 'antigravity' && personal
          }
        : null,
    [
      workspaceId,
      epoch,
      writable,
      sessionId,
      tabId,
      latest,
      agent,
      personal,
      isVisible,
      isFocusedGroup
    ]
  )
  return (
    <>
      <NativeChatDockStandaloneJoinedCardSlot />
      {botServerDown && hostOutage ? (
        <BotServerOutageCard key={hostOutage.environmentId} outage={hostOutage} />
      ) : null}
      {composerShown && <NativeChatInstallSlot install={install} inCard={setupFailedInCard} />}
      {composerShown ? (
        <ChatAssistContext.Provider value={target}>
          <NativeChatComposer
            ref={composerRef}
            terminalTabId={pane.tabId}
            paneKey={paneKey}
            draftScopeKey={structuredAgentSessionDraftScopeKey(pane.sessionId)}
            targetPtyId={null}
            agent={pane.agent}
            {...composerStopControls}
            unavailableHint={install.unavailableHint}
            steerHead={steerHead}
            structuredTransport={transport}
            notices={notices}
            recallSource={{ messages, withoutImageMarkers: true }}
          />
        </ChatAssistContext.Provider>
      ) : null}
    </>
  )
}
