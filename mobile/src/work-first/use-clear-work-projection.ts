import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { inboxCacheKey } from './work-inbox-cache'
import { hostQueryPersistenceOf } from '../query/host-query-persistence'
import { useEffect } from 'react'

export function clearWorkProjection(cache: QueryClient, hostId: string) {
  const inbox = inboxCacheKey(hostId)
  if (inbox) {
    const persistence = hostQueryPersistenceOf(cache, hostId)
    if (persistence) {
      void persistence.forget(inbox)
    } else {
      cache.removeQueries({ queryKey: inbox.queryKey })
    }
  }
  for (const key of [
    'work-board',
    'work-board-unread',
    'work-board-todos',
    'work-board-doc-watch'
  ]) {
    cache.removeQueries({ queryKey: [key, hostId] })
  }
}

export function useClearWorkProjection(hostId: string, denied: boolean) {
  const cache = useQueryClient()
  useEffect(() => {
    if (denied) {
      clearWorkProjection(cache, hostId)
    }
  }, [cache, hostId, denied])
}
