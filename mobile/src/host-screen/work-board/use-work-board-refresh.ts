import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { AppState } from 'react-native'
import { subscribeSharedClientEvents } from '../../transport/connection/shared-client-events'
import { refetchHostQueryAfterInFlight } from '../../query/host-event-router'

export function useWorkBoardRefresh(hostId: string, client: RpcClient | null) {
  const cache = useQueryClient()
  useQuery({
    queryKey: ['work-board-doc-watch', hostId],
    enabled: Boolean(client),
    staleTime: 15 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: false,
    queryFn: async () => {
      if (!client) {
        return null
      }
      const reply = await client.sendRequest(
        'mobileRelay.workBoard.docWatch.refresh',
        {},
        { failWhenDisconnected: true }
      )
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      await cache.invalidateQueries({ queryKey: ['work-board', hostId], exact: true })
      return true
    }
  })
  useEffect(() => {
    if (!client) {
      return
    }
    const boardKey = ['work-board', hostId]
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      const query = cache.getQueryCache().find({ queryKey: boardKey, exact: true })
      if (query) {
        refetchHostQueryAfterInFlight(cache, query)
      }
    }
    const stopResources = client.subscribe('workBoard.resource.subscribe', {}, refresh)
    const unsubscribe = subscribeSharedClientEvents(client, (event) => {
      if (
        timer === undefined &&
        (event.type === 'worktreeRowsChanged' ||
          event.type === 'worktreesChanged' ||
          event.type === 'reposChanged')
      ) {
        timer = setTimeout(() => {
          timer = undefined
          refresh()
        }, 250)
      }
    })
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        for (const queryKey of [boardKey, ['work-board-unread', hostId]]) {
          void cache.refetchQueries({ queryKey, type: 'active' }, { cancelRefetch: false })
        }
      }
    })
    return () => {
      clearTimeout(timer)
      stopResources()
      unsubscribe()
      appState.remove()
    }
  }, [cache, client, hostId])
}
