import { resolveMobileNativeChatSessionId } from './conversation/mobile-native-chat-eligibility'
import { useMemo } from 'react'
import type { MobileSessionGroups } from '../mobile-session-groups'

export function useChatImageSource(
  {
    connection: { client },
    route: { hostId, worktreeId },
    selection: { activeSessionTab }
  }: Pick<MobileSessionGroups, 'connection' | 'route' | 'selection'>,
  executionHost: string | null | undefined
) {
  const imageSessionId = resolveMobileNativeChatSessionId(activeSessionTab)
  const cacheScope = JSON.stringify([executionHost, imageSessionId])
  return useMemo(
    () => (client ? { client, hostId, worktreeId, cacheScope } : undefined),
    [client, hostId, worktreeId, cacheScope]
  )
}
