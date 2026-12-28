import { useEffect, useRef } from 'react'
import type { useMobileStructuredSessionOpening } from '../use-mobile-structured-session-opening'
import {
  matchesWorkCoordinator,
  workspaceCoordinatorKey
} from '../../../../src/shared/work-items/work-coordinator-key'
import { resolveMobileNativeChatSessionId } from '../native-chat/conversation/mobile-native-chat-eligibility'
import type { MobileSessionTab } from './mobile-session-tabs'
import type { MobileSessionGroups } from '../mobile-session-groups'

export function mobileCoordinatorKey(tab?: MobileSessionTab | null) {
  if (tab?.type === 'agent-session') {
    return workspaceCoordinatorKey('chat', tab.sessionId)
  }
  if (tab?.type === 'terminal') {
    return workspaceCoordinatorKey('terminal', tab.parentTabId ?? tab.id)
  }
  return null
}

export function workCoordinatorTab(tabs: readonly MobileSessionTab[], key: string) {
  return tabs.find((tab) => {
    if (tab.type !== 'terminal' && tab.type !== 'agent-session') {
      return false
    }
    return matchesWorkCoordinator(
      key,
      tab.type === 'terminal' ? 'terminal' : 'chat',
      tab.type === 'terminal' ? (tab.parentTabId ?? tab.id) : tab.sessionId,
      resolveMobileNativeChatSessionId(tab) ?? undefined
    )
  })
}

export function useDefaultWorkCoordinatorTab(
  scope: Pick<
    MobileSessionGroups,
    'route' | 'connection' | 'workspace' | 'terminalState' | 'tabState' | 'tabSwitching'
  >,
  openNativeSession: ReturnType<typeof useMobileStructuredSessionOpening>,
  targeted: boolean
) {
  const {
    workspace: { coordinatorKey },
    terminalState: { terminalsLoaded },
    tabSwitching: { tabChoice },
    tabState: { sessionTabs }
  } = scope
  const tried = useRef<{ choice: typeof tabChoice; key: string } | null>(null)
  const {
    route: { worktreeId },
    connection: { connState }
  } = scope
  useEffect(() => {
    if (
      targeted ||
      !coordinatorKey ||
      !terminalsLoaded ||
      sessionTabs.length > 0 ||
      tabChoice.explicit ||
      connState !== 'connected'
    ) {
      return
    }
    if (
      coordinatorKey.startsWith('orca:chat:') &&
      !(tried.current?.choice === tabChoice && tried.current.key === coordinatorKey)
    ) {
      tried.current = { choice: tabChoice, key: coordinatorKey }
      void openNativeSession({
        kind: 'history',
        structuredSession: {
          workspaceId: worktreeId,
          sessionId: coordinatorKey.slice('orca:chat:'.length)
        }
      })
    }
  }, [
    targeted,
    coordinatorKey,
    terminalsLoaded,
    tabChoice,
    connState,
    worktreeId,
    sessionTabs.length,
    openNativeSession
  ])
}
