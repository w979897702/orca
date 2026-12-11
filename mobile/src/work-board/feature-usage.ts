import { createContext, useContext, useEffect, useRef } from 'react'
import type { UsageFeatureId } from '../../../src/shared/work-items/feature-usage-catalog'
import type { LocalHtmlRpcClient } from '../browser/local-html/mobile-loopback-resource'

export const MobileBoardUsage = createContext<LocalHtmlRpcClient | null>(null)
export function useMobileBoardUsage() {
  const client = useContext(MobileBoardUsage)
  return (id: UsageFeatureId) => trackMobileUsage(client, id)
}
export function useTrackBoardVisit(
  subscribed: boolean,
  active: boolean,
  client: LocalHtmlRpcClient | null
) {
  const viewed = useRef(false)
  useEffect(() => {
    if (!subscribed) {
      viewed.current = false
    } else if (active && !viewed.current) {
      viewed.current = true
      trackMobileUsage(client, 'enter')
    }
  }, [subscribed, active, client])
}
export function trackMobileUsage(client: LocalHtmlRpcClient | null, featureId: UsageFeatureId) {
  void client
    ?.sendRequest(
      'mobileRelay.workBoard.usage.track',
      { featureId },
      { failWhenDisconnected: true }
    )
    .catch(() => {})
}

export function mobileUsageAction<A extends unknown[]>(
  send: (id: UsageFeatureId) => void,
  id: UsageFeatureId,
  action: (...args: A) => void
) {
  return (...args: A) => {
    send(id)
    action(...args)
  }
}

export function trackMobileSearch(
  query: string,
  send: (id: UsageFeatureId) => void,
  setQuery: (query: string) => void
) {
  return (next: string) => {
    if (!query.trim() && next.trim()) {
      send('search')
    }
    setQuery(next)
  }
}
