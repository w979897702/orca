import { useState, useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type BoardPage,
  mobileWorkBoardSnapshot
} from '../../../../src/shared/work-items/mobile-work-board'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'

export function useBoardSnapshot(client: RpcClient | null, hostId: string, active: boolean) {
  const t = useMobileTranslation()
  const cache = useQueryClient()
  const [page, setPage] = useState<BoardPage>({})
  const manualRefresh = useRef(false)
  const board = useQuery({
    queryKey: ['work-board', hostId],
    queryFn: async () => {
      if (!client) {
        throw new Error(t('common.waitingForHost', 'Waiting for host…'))
      }
      const refresh = manualRefresh.current
      manualRefresh.current = false
      const reply = await client.sendRequest(
        'mobileRelay.workBoard',
        { ...page, mode: 'summary', refresh },
        {
          failWhenDisconnected: true
        }
      )
      if (!reply.ok) {
        throw new Error(
          isMobileMethodUnavailableError(reply.error.code, reply.error.message)
            ? t('components.protocolBlockScreen.updateDesktopTitle', 'Update Orca on this host')
            : reply.error.message
        )
      }
      const snapshot = mobileWorkBoardSnapshot.parse(reply.result)
      if (snapshot.unreadScopeVersion) {
        void cache.invalidateQueries(
          { queryKey: ['work-board-unread', hostId, snapshot.unreadScopeVersion] },
          { cancelRefetch: false }
        )
      }
      return snapshot
    },
    enabled: active,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: 30_000
  })
  const { refetch } = board
  const previous = useRef(JSON.stringify({ historyLimit: 0, version: null, search: false }))
  useEffect(() => {
    const next = JSON.stringify(page)
    if (active && page.historyLimit !== undefined && previous.current !== next) {
      previous.current = next
      void refetch()
    }
  }, [active, page, refetch])
  return { board, manualRefresh, setPage }
}
