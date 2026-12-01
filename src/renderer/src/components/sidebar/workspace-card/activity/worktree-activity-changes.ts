import type { AppState } from '@/store/types'
import type { AgentStatusProjection } from '@/store/slices/agent-status/projection/agent-status-projection'
import { getTerminalTabOwnerWorktreeId } from '@/store/terminals/ownership/terminal-tab-owner-index'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { forEachChangedKey } from '@/components/sidebar/workspace-card/slots/worktree-card-slot-layout-invalidation'
import { paneKeyTabId } from '@/store/slices/workspace-attention/workspace-live-markers'

type Seen = {
  projection: AgentStatusProjection
  cursor: number
  tabs: AppState['tabsByWorktree']
  foreground: AppState['paneForegroundAgentByPaneKey']
  /** What those selectors read besides the agent projection, by how a change names its workspaces. */
  byWorkspace: readonly Readonly<Record<string, unknown>>[]
  byTab: readonly Readonly<Record<string, unknown>>[]
  /** Sleep answers, stopped hosts and workspace owners: a change re-reads every workspace. */
  unkeyed: readonly unknown[]
}

function see(state: AppState): Seen {
  const projection = state.agentStatusByPaneKey.projection
  return {
    projection,
    cursor: projection.worktreeChanges.cursor(),
    tabs: state.tabsByWorktree,
    foreground: state.paneForegroundAgentByPaneKey,
    byWorkspace: [state.tabsByWorktree, state.browserTabsByWorktree, state.unifiedTabsByWorktree],
    byTab: [state.ptyIdsByTabId, state.terminalLayoutsByTabId, state.runtimePaneTitlesByTabId],
    unkeyed: [
      state.structuredChatSleptAtByPaneKey,
      state.wslHostStatuses,
      state.repos,
      selectFolderWorkspaces(state),
      state.projectGroups
    ]
  }
}

function sameItems(before: readonly unknown[], after: readonly unknown[]): boolean {
  return before.every((item, index) => item === after[index])
}

function sameSeen(before: Seen, after: Seen): boolean {
  return (
    before.projection === after.projection &&
    before.cursor === after.cursor &&
    before.foreground === after.foreground &&
    sameItems(before.byWorkspace, after.byWorkspace) &&
    sameItems(before.byTab, after.byTab) &&
    sameItems(before.unkeyed, after.unkeyed)
  )
}

/** Workspaces whose attention the step between two reads may have changed; null when any may have. */
function changedBetween(before: Seen, after: Seen): Set<string> | null {
  if (before.projection !== after.projection || !sameItems(before.unkeyed, after.unkeyed)) {
    return null
  }
  const agents = after.projection.worktreeChanges.since(before.cursor)
  if (!agents) {
    return null
  }
  const changed = new Set(agents)
  const add = (id: string): void => {
    changed.add(id)
  }
  before.byWorkspace.forEach((record, index) =>
    forEachChangedKey(record, after.byWorkspace[index], add)
  )
  // A tab that moved changed both workspaces' tab lists above; its own records follow its new owner.
  // The shared owner index follows tab-bucket writes by the buckets they name, so a title write
  // looks up only its own tab instead of rebuilding ownership over every bucket.
  if (!sameItems(before.byTab, after.byTab) || before.foreground !== after.foreground) {
    const addOwner = (tabId: string): void => {
      const id = getTerminalTabOwnerWorktreeId(after.tabs, tabId)
      if (id !== null) {
        changed.add(id)
      }
    }
    before.byTab.forEach((record, index) => forEachChangedKey(record, after.byTab[index], addOwner))
    forEachChangedKey(before.foreground, after.foreground, (paneKey) => {
      const tabId = paneKeyTabId(paneKey)
      if (tabId) {
        addOwner(tabId)
      }
    })
  }
  return changed
}

const NO_CHANGES: ReadonlySet<string> = new Set()

/** 返回可能改变侧栏活动状态的工作区。首次读取或全量重建时返回 null。 */
export function createWorktreeActivityChangeReader() {
  let seen: Seen | null = null
  return (state: AppState): ReadonlySet<string> | null => {
    const now = see(state)
    const previous = seen
    seen = now
    if (previous && sameSeen(previous, now)) {
      return NO_CHANGES
    }
    return previous ? changedBetween(previous, now) : null
  }
}
