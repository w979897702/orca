import { useHomeCatalog } from '../work-first/use-home-catalog'
import { holdsRestoredHostQueryData } from '../query/host-query-persistence'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  hashKey,
  useQueries,
  useQueryClient,
  type QueryObserverResult
} from '@tanstack/react-query'
import { warmUpWebShell } from '../../modules/orca-mobile-web-shell/src/index'
import {
  countAgentsNeedingYouByHost,
  selectAgentsNeedingYou,
  type AgentListInput
} from '../agents/agent-list-rows'
import { useAgentActivityWrites } from '../agents/use-agent-activity-writes'
import { activityBotItemsQuery } from '../activity/activity-bot-items-query'
import { useActivityBotCount } from '../activity/use-activity-bot-items'
import { accountsSnapshotOptions, accountsSnapshotKey } from '../accounts/accounts-snapshot-stream'
import type { AccountsSnapshot } from '../accounts/accounts-snapshot'
import { HOST_LIST_TARGET, NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { useNow } from '../hooks/use-now'
import {
  selectConnectableHostProfiles,
  sortHostsByLastConnected
} from '../host-catalog/host-catalog-selection'
import { phoneComputers } from '../account/computers/phone-computers'
import {
  useAccountComputersRefresh,
  useHomeComputers
} from '../account/computers/use-account-computers'
import { hostObserverOptions, type HostQuery } from '../query/host-query'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { homeStatsQuery } from '../stats/home-stats-summary-read'
import { totalHomeStats, type HomeStatsRow } from '../stats/home-stats-total'
import { useHomeBots } from './bots/use-home-bots'
import { botAskCount, feedAskRows } from './feed-ask-rows'
import { useFeedAsks } from './use-feed-asks'
import { projectHomeHostConnections } from './home-host-connection-projection'
import { useCalmHomeHostStates } from './use-calm-home-host-states'
import { useHomeStoredCountsRestore } from './use-home-stored-counts-restore'
import { useHomeUnreachableHosts } from './use-home-unreachable-hosts'
import { useMobileHomeHostConnections } from './use-mobile-home-host-connections'
import { useHomeAgentRefetch } from './use-home-agent-refetch'
import { useHomeActiveAgents } from './use-home-active-agents'
import { hydrateHomeTabHosts } from './tabs/home-tab-host'
import { useHomeWorktreeInfo } from './use-home-wsl-agents'

export type MobileHomeData = ReturnType<typeof useMobileHomeData>

// A paired desktop with its client, or none while Home holds no connection to it (disconnected, never opened).
type HomeHost = { hostId: string; client: RpcClient | null }

// Home reads one of each per paired desktop. Reads stay on while a desktop connects: the connected edge
// re-reads them the moment it lands, with no render in between, and a read tried before it is refused at once.
const homeQueryOptions = <TData>(
  query: HostQuery<typeof NO_HOST_LIST_INPUT, TData>,
  host: HomeHost
) => hostObserverOptions(query, host.client, host.hostId, HOST_LIST_TARGET, NO_HOST_LIST_INPUT)

export function useMobileHomeData(options?: { readAllBotAsks?: boolean }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const {
    homeFocused,
    hostCatalog: loadedHostCatalog,
    hostCatalogAuthoritative,
    hostCatalogLoaded,
    setLoadedHostCatalog,
    retryCatalog
  } = useHomeCatalog(router)
  const hostCatalog = useHomeComputers(loadedHostCatalog)
  useAccountComputersRefresh(homeFocused, hostCatalog.length === 0)
  const hosts = useMemo(() => selectConnectableHostProfiles(hostCatalog), [hostCatalog])
  const connections = useMobileHomeHostConnections(hosts, hostCatalog)
  const { allClients, hostLastConnected, hostStates: rawHostStates } = connections
  const hostConnections = useMemo(() => projectHomeHostConnections(allClients), [allClients])
  // Calm transient drops and background suspension before Home's rows, agents, and Tasks project them.
  const hostStates = useCalmHomeHostStates(rawHostStates, hostLastConnected, hostConnections)
  const allClientsRef = useRef(allClients)
  // Every paired desktop keeps its last counts and totals on Home, connected or not.
  const homeHosts = useMemo((): HomeHost[] => {
    const clients = new Map(allClients.map((entry) => [entry.hostId, entry.client]))
    return hosts.map((host) => ({ hostId: host.id, client: clients.get(host.id) ?? null }))
  }, [hosts, allClients])
  // A read from before the desktop's latest connect, or from an earlier launch, can't vouch for agents or usage.
  const isLive = useCallback(
    (hostId: string, readAt: number): boolean => {
      const connectedAt = hostLastConnected[hostId]
      return connectedAt != null && readAt >= connectedAt
    },
    [hostLastConnected]
  )

  useHomeStoredCountsRestore(queryClient, loadedHostCatalog)

  // A hidden Home reads nothing; coming back reads what went stale meanwhile.
  const worktreeInfo = useHomeWorktreeInfo(homeHosts, isLive, homeFocused, hostStates)
  const statsQueries = useMemo(
    () => homeHosts.map((host) => homeQueryOptions(homeStatsQuery, host)),
    [homeHosts]
  )
  const combineStats = useCallback(
    (results: QueryObserverResult<HomeStatsRow>[]): Record<string, HomeStatsRow> =>
      Object.fromEntries(homeHosts.map(({ hostId }, at) => [hostId, results[at]?.data])),
    [homeHosts]
  )
  const statsByHost = useQueries({
    queries: statsQueries,
    combine: combineStats,
    subscribed: homeFocused
  })
  const accountsQueries = useMemo(
    () => homeHosts.map(({ hostId }) => accountsSnapshotOptions(hostId)),
    [homeHosts]
  )
  // 离线快照只用来展示上次已确认账号的额度。
  const combineAccounts = useCallback(
    (
      results: QueryObserverResult<AccountsSnapshot | null>[]
    ): Record<string, { snapshot: AccountsSnapshot; live: boolean }> => {
      const byHost: Record<string, { snapshot: AccountsSnapshot; live: boolean }> = {}
      homeHosts.forEach(({ hostId }, at) => {
        const result = results[at]
        if (result?.data && hostStates[hostId] !== 'auth-failed') {
          byHost[hostId] = {
            snapshot: result.data,
            live:
              hostStates[hostId] === 'connected' &&
              isLive(hostId, result.dataUpdatedAt) &&
              !holdsRestoredHostQueryData(queryClient, hashKey(accountsSnapshotKey(hostId)))
          }
        }
      })
      return byHost
    },
    [homeHosts, hostStates, isLive, queryClient]
  )
  const accountsByHost = useQueries({
    queries: accountsQueries,
    combine: combineAccounts,
    subscribed: homeFocused
  })

  const hasPairedHost = hosts.length > 0
  useEffect(() => {
    if (hasPairedHost) {
      warmUpWebShell()
    }
  }, [hasPairedHost])

  useEffect(() => {
    allClientsRef.current = allClients
  }, [allClients])

  useEffect(() => {
    void hydrateHomeTabHosts()
  }, [])

  useEffect(() => {
    if (homeFocused) {
      void queryClient.invalidateQueries({
        queryKey: ['orca'],
        predicate: ({ queryKey }) => queryKey[2] === activityBotItemsQuery.family,
        refetchType: 'none'
      })
    }
  }, [queryClient, homeFocused])

  const sortedHosts = useMemo(() => sortHostsByLastConnected(hosts), [hosts])
  const sortedHostCatalog = useMemo(() => sortHostsByLastConnected(hostCatalog), [hostCatalog])
  // One clock for every agent count, so Feed, the Agents badge and each desktop agree.
  const now = useNow(30_000, homeFocused)
  const {
    refreshAgents,
    refreshFeed: refreshHosts,
    refetchWrittenAgents
  } = useHomeAgentRefetch(allClientsRef)
  const refreshFeed = useCallback(async () => {
    await Promise.all([refreshHosts(), phoneComputers.refresh()])
  }, [refreshHosts])
  const agentActivity = useAgentActivityWrites(allClients, refetchWrittenAgents)
  const { pendingActivity } = agentActivity
  const agentList = useMemo<AgentListInput>(
    () => ({
      hosts: sortedHosts,
      hostStates,
      worktreeInfo,
      now,
      pendingActivity
    }),
    [sortedHosts, hostStates, worktreeInfo, now, pendingActivity]
  )
  const agentsNeedingYou = useMemo(() => selectAgentsNeedingYou(agentList), [agentList])
  const needsYouByHost = useMemo(
    () => countAgentsNeedingYouByHost(agentsNeedingYou),
    [agentsNeedingYou]
  )
  const connectedHosts = useMemo(
    () => sortedHosts.filter((host) => hostStates[host.id] === 'connected'),
    [sortedHosts, hostStates]
  )
  const hostIds = useMemo(() => hosts.map((host) => host.id), [hosts])
  const stats = useMemo(() => totalHomeStats(statsByHost, hostIds), [statsByHost, hostIds])
  const { autoConnectHostIds, hostAttempts } = connections
  const unreachableHosts = useHomeUnreachableHosts(
    hosts,
    { autoConnectHostIds, hostAttempts, hostConnections, hostLastConnected, hostStates },
    now
  )
  // A desktop still dialing may yet connect; one Home never dials or gave up on won't.
  const hostsConnecting = hosts.some(
    (host) => hostStates[host.id] !== 'connected' && !unreachableHosts.has(host.id)
  )
  const { activeAgents, activePending, activeKnown } = useHomeActiveAgents(
    agentList,
    autoConnectHostIds,
    hostAttempts,
    unreachableHosts,
    hostCatalogLoaded
  )
  const bots = useHomeBots({
    homeHosts,
    hosts: sortedHosts,
    hostStates,
    unreachableHosts,
    worktreeInfo,
    now,
    subscribed: homeFocused
  })

  const needsYou = useFeedAsks({
    agents: agentsNeedingYou,
    bots: bots.rows,
    clients: allClients,
    active: homeFocused,
    now,
    ...(options?.readAllBotAsks ? { maxItemBots: null } : {})
  })
  // Omit unfetchedItemsByBot; needsYou.unfetchedAsks already counts every bot's unread items.
  const botAsks = useMemo(
    () => botAskCount(feedAskRows(needsYou.asks, bots.rows)) + needsYou.unfetchedAsks,
    [needsYou.asks, needsYou.unfetchedAsks, bots.rows]
  )
  const activityNeedsYou =
    agentsNeedingYou.length + useActivityBotCount(bots.rows, allClients, homeFocused, now)

  return {
    ...connections,
    hostStates,
    activityNeedsYou,
    needsYou,
    /** The Bots tab's badge: the asks its Needs you lists. */
    botAsks,
    accountsByHost,
    applyAgentActivity: agentActivity.apply,
    activeAgents,
    activePending,
    activeKnown,
    bots,
    agentList,
    agentsNeedingYou,
    connectedHosts,
    hostCatalog,
    hostCatalogAuthoritative,
    retryCatalog,
    hostCatalogLoaded,
    hostConnections,
    homeFocused,
    hostsConnecting,
    needsYouByHost,
    refreshAgents,
    refreshFeed,
    router,
    setHostCatalog: setLoadedHostCatalog,
    sortedHostCatalog,
    sortedHosts,
    stats,
    unreachableHosts,
    worktreeInfo
  }
}
