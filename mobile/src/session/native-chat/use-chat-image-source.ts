import { resolveMobileNativeChatSessionId } from './conversation/mobile-native-chat-eligibility'
import { useMemo } from 'react'
import type { MobileSessionController } from '../use-mobile-session-controller'

export function useChatImageSource(
  { client, hostId, worktreeId, activeSessionTab }: MobileSessionController,
  executionHost: string | null | undefined
) {
  const imageSessionId = resolveMobileNativeChatSessionId(activeSessionTab)
  const cacheScope = JSON.stringify([executionHost, imageSessionId])
  return useMemo(
    () => (client ? { client, hostId, worktreeId, cacheScope } : undefined),
    [client, hostId, worktreeId, cacheScope]
  )
}
