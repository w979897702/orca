import { useState, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type BoardPage,
  mobileWorkBoardSnapshot
} from '../../../../src/shared/work-items/mobile-work-board'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'

import { shouldRetryHostQuery } from '../../query/host-query-errors'
import { useClearWorkProjection } from '../../work-first/use-clear-work-projection'

const delays = [500, 1500]
function transient(error: Error) {
  if ('code' in error) {
    return ['timeout', 'request_timeout', 'network_error', 'unavailable', 'disconnected'].includes(
      String(error.code)
    )
  }
  return (
    shouldRetryHostQuery(0, error) ||
    /timed out|timeout|network error|failed to fetch|connection (?:reset|closed)|econnreset|etimedout/i.test(
      error.message
    )
  )
}

export function useBoardSnapshot(client: RpcClient | null, hostId: string, active: boolean) {
  const t = useMobileTranslation()
  const cache = useQueryClient()
  const [page, setPage] = useState<BoardPage>({})
  const manualRefresh = useRef(false)
  const [phase, setPhase] = useState<'waiting' | 'ready' | 'denied'>('waiting')
  if (!active && phase !== 'waiting') {
    setPhase('waiting')
  }
  const denied = phase === 'denied'
  useClearWorkProjection(hostId, denied)
  const board = useQuery({
    queryKey: ['work-board', hostId],
    queryFn: async ({ signal }) => {
      if (!client) {
        throw new Error(t('common.waitingForHost', 'Waiting for host…'))
      }
      const refresh = manualRefresh.current
      manualRefresh.current = false
      const reply = await client.sendRequest(
        'mobileRelay.workBoard',
        { ...page, mode: 'summary', refresh },
        {
          signal,
          failWhenDisconnected: true
        }
      )
      if (!reply.ok) {
        if (reply.error.code === 'unauthorized' && !signal.aborted) {
          setPhase('denied')
        }
        throw Object.assign(
          new Error(
            isMobileMethodUnavailableError(reply.error.code, reply.error.message)
              ? t('components.protocolBlockScreen.updateDesktopTitle', 'Update Orca on this host')
              : reply.error.message
          ),
          { code: reply.error.code }
        )
      }
      const snapshot = mobileWorkBoardSnapshot.parse(reply.result)
      if (snapshot.unreadScopeVersion) {
        void cache.invalidateQueries(
          { queryKey: ['work-board-unread', hostId, snapshot.unreadScopeVersion] },
          { cancelRefetch: false }
        )
      }
      if (!signal.aborted) {
        setPhase('ready')
      }
      return snapshot
    },
    enabled: active && !denied,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: (count, error) => count < delays.length && transient(error),
    retryDelay: (count) => delays[count] ?? 0,
    refetchInterval: (query) => (query.state.error ? false : 30_000)
  })
  const { refetch } = board
  const previous = useRef(JSON.stringify({ historyLimit: 0, version: null, search: false }))
  useEffect(() => {
    const next = JSON.stringify(page)
    if (active && !denied && page.historyLimit !== undefined && previous.current !== next) {
      previous.current = next
      void refetch()
    }
  }, [active, denied, page, refetch])
  return { board, denied, awaitingSnapshot: phase === 'waiting', manualRefresh, setPage }
}
