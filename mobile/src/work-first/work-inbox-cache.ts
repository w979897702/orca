import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import {
  mobileWorkBoardItem,
  mobileWorkBoardSnapshot,
  type MobileWorkBoardSnapshot
} from '../../../src/shared/work-items/mobile-work-board'
import { hostQueryKey } from '../query/host-query-key'
import { persistedHostQueryKey } from '../query/host-query-persistence'
import { HOST_LIST_TARGET, NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'

// 离线只保留列表摘要。会话、消息、路径、链接和实时状态不写入设备缓存。
const inboxSchema = mobileWorkBoardSnapshot
  .pick({
    items: true,
    pinnedWorkIds: true,
    mobilePinnedCollapsed: true,
    releaseManagementEnabled: true
  })
  .extend({
    items: mobileWorkBoardItem
      .pick({
        id: true,
        identifier: true,
        title: true,
        status: true,
        priority: true,
        group: true,
        repos: true
      })
      .array()
  })
const inboxFamily = { family: 'workBoard.inbox', persist: { version: 1, dataSchema: inboxSchema } }
const key = (hostId: string) =>
  hostQueryKey(hostId, inboxFamily.family, HOST_LIST_TARGET, NO_HOST_LIST_INPUT)
export const inboxCacheKey = (hostId: string) => persistedHostQueryKey(inboxFamily, key(hostId))
const meta = { streamBacked: true, persist: inboxFamily.persist }

export function useWorkInboxCache(
  hostId: string,
  snapshot: MobileWorkBoardSnapshot | undefined,
  connected: boolean
) {
  const client = useQueryClient()
  const stored = useQuery<MobileWorkBoardSnapshot>({
    queryKey: key(hostId),
    meta,
    queryFn: skipToken,
    enabled: false
  })
  useEffect(() => {
    if (snapshot && connected) {
      client.setQueryData(key(hostId), inboxSchema.parse(snapshot))
    }
  }, [client, hostId, snapshot, connected])
  return snapshot ?? stored.data
}
