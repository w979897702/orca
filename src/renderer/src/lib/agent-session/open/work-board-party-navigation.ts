import { workBoardNavigation } from './work-board-session-navigation'
import { callStructuredSessionParty } from './structured-session-restore'
import { findTerminalHandleTarget } from '@/components/terminal-pane/links/handles/terminal-handle-links'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { OrchestrationCrewRow } from '../../../../../shared/orchestration/orchestration-crew'

export function openWorkTerminal(handle: string) {
  const navigate = workBoardNavigation()
  const tab = navigate && findTerminalHandleTarget(handle, useAppStore.getState(), null)
  return !!tab && navigate({ kind: 'terminal', worktreeId: tab.worktreeId, sessionId: tab.tabId })
}

export async function openWorkParty(
  host: RuntimeClientTarget,
  address: string,
  messageIds: string[],
  includeTerminal = true
) {
  if (host.kind !== 'local' || !workBoardNavigation()) {
    return false
  }
  // 旧主机可能只支持原生打开，定位失败时沿用原来的处理。
  const result = await callStructuredSessionParty(
    host,
    'orchestration.partyLocation',
    address,
    messageIds
  ).catch(() => null)
  const location = result?.location
  if (location?.kind === 'chat') {
    return workBoardNavigation()?.(location) ?? false
  }
  return (
    includeTerminal &&
    location?.kind === 'terminal' &&
    !location.environmentId &&
    openWorkTerminal(location.handle)
  )
}

export async function openCrewTargetInWork(
  host: RuntimeClientTarget,
  target: OrchestrationCrewRow['openTarget']
) {
  const navigate = workBoardNavigation()
  if (!navigate || host.kind !== 'local' || !target) {
    return false
  }
  if (target.kind === 'chat') {
    return navigate(target)
  }
  if (target.kind === 'terminal') {
    return openWorkTerminal(target.handle)
  }
  return openWorkParty(host, target.address, [])
}
