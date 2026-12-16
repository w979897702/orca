import type { AppState } from '@/store/types'
import { useMemo } from 'react'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useShallow } from '@/store/shallow'
import { resolveTerminalTabActivityStatus } from '@/components/tab-bar/terminal-tabs/terminal-tab-activity-status'
import { chatPaneAddressTabId } from '../../../../shared/agent-session/view/chat-pane-address'
import { workSessionKey } from '../../../../shared/work-items/work-board-session'
import type { WorkActivity } from './WorkBoardCoordinator'
import type { Item } from './work-board-rpc'
import type { SessionActivity } from './work-board-session-visibility'

export function workSessionStatus(
  state: Pick<
    AppState,
    | 'tabsByWorktree'
    | 'agentStatusByPaneKey'
    | 'agentStatusEpoch'
    | 'runtimePaneTitlesByTabId'
    | 'ptyIdsByTabId'
    | 'paneForegroundAgentByPaneKey'
    | 'terminalLayoutsByTabId'
  >,
  s: NonNullable<Item['orcaSessions']>[number]
) {
  const id = s.kind === 'chat' ? chatPaneAddressTabId(s.sessionId) : s.sessionId
  const tab = s.kind === 'terminal' && state.tabsByWorktree[s.worktreeId]?.find((t) => t.id === id)
  return resolveTerminalTabActivityStatus({
    tab: tab || { id, title: s.title },
    agentStatusByPaneKey: state.agentStatusByPaneKey,
    agentStatusEpoch: state.agentStatusEpoch,
    runtimePaneTitlesByTabId: state.runtimePaneTitlesByTabId,
    ptyIdsByTabId: state.ptyIdsByTabId,
    paneForegroundAgentByPaneKey: state.paneForegroundAgentByPaneKey,
    terminalLayout: state.terminalLayoutsByTabId[id]
  })
}

export function useWorkSessionActivity(sessions: Item['orcaSessions'], activity?: WorkActivity) {
  const statuses = useAppStoreFields(
    [
      'tabsByWorktree',
      'agentStatusByPaneKey',
      'agentStatusEpoch',
      'runtimePaneTitlesByTabId',
      'ptyIdsByTabId',
      'paneForegroundAgentByPaneKey',
      'terminalLayoutsByTabId'
    ],
    useShallow((state) => sessions?.map((session) => workSessionStatus(state, session)))
  )
  const times = useAppStoreFields(
    ['agentStatusByPaneKey', 'agentStatusEpoch'],
    useShallow((state) =>
      sessions?.flatMap((s) => {
        const id = s.kind === 'chat' ? chatPaneAddressTabId(s.sessionId) : s.sessionId
        let at = 0
        let startedAt = 0
        for (const key of state.agentStatusByPaneKey.keysForTab(id)) {
          const row = state.agentStatusByPaneKey.get(key)
          if (row && !row.connectionId) {
            startedAt = Math.max(startedAt, row.turnStartedAt ?? row.mainAgent?.stateStartedAt ?? 0)
            const stamp =
              s.kind === 'chat'
                ? (row.turnEndedAt ?? row.turnStartedAt)
                : (row.evidenceObservedAt ?? row.updatedAt)
            at = Math.max(at, stamp ?? 0)
          }
        }
        return [at, startedAt]
      })
    )
  )
  const workers = useMemo(
    () => new Map(activity?.workers.map((w) => [`orca:${w.kind}:${w.sessionId}`, w])),
    [activity?.workers]
  )
  const live = useMemo(() => {
    const entries = new Map<string, SessionActivity>()
    sessions?.forEach((s, i) => {
      const key = workSessionKey(s)
      const worker = workers.get(key)
      entries.set(key, {
        status: statuses?.[i] ?? 'inactive',
        workerState: worker?.waiting || worker?.pending ? 'waiting' : worker?.state,
        updatedAt: Math.max(times?.[i * 2] ?? 0, worker?.updatedAt ?? 0),
        runningSince: Math.max(times?.[i * 2 + 1] ?? 0, worker ? Date.parse(worker.createdAt) : 0)
      })
    })
    return entries
  }, [sessions, statuses, times, workers])
  return { live, workers }
}
