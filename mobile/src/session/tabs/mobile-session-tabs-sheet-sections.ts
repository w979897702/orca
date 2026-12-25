import type {
  MobileSessionTabEntry,
  MobileSessionTabGroup,
  MobileSessionTabRow,
  MobileSessionTabSummary
} from './mobile-session-tab-rows'
import { isMobileTerminalTabRunningAgent } from './mobile-terminal-tab-agent'
import { mobileCoordinatorKey, workCoordinatorTab } from './use-default-work-coordinator-tab'

type Entry = MobileSessionTabEntry<MobileSessionTabRow>
export type MobileSessionTabSectionGroup = 'coordinator' | MobileSessionTabGroup
type Placement = { group: MobileSessionTabSectionGroup; older: boolean }
const GROUP_ORDER: readonly MobileSessionTabSectionGroup[] = [
  'coordinator',
  'needs-you',
  'working',
  'other'
]

const DAY_MS = 24 * 60 * 60 * 1000
/** Fewer tabs than this all fit on a screen or two, so nothing folds away. */
const OLDER_FOLD_MIN_TABS = 10

const settled = (row: MobileSessionTabRow) => row.dotState === 'done' || row.dotState === 'idle'

// Still the agent's tab, not a shell it returned to (which keeps the agent's finished status).
const isAgentTab = (tab: MobileSessionTabSummary['tab']) =>
  tab.type === 'agent-session' || (tab.type === 'terminal' && isMobileTerminalTabRunningAgent(tab))

export function mobileSessionTabEntryGroup(
  entry: Entry,
  coordinatorKey: string | null = null
): MobileSessionTabSectionGroup {
  if (coordinatorKey) {
    const tabs = entry.kind === 'tab' ? [entry.tab.tab] : entry.panes.map((row) => row.tab)
    if (workCoordinatorTab(tabs, coordinatorKey)) {
      return 'coordinator'
    }
  }
  return entry.kind === 'tab' ? entry.tab.group : entry.group
}

/**
 * Where each entry sits while the sheet is open: its section, and whether it folds into Older (a
 * done or idle agent nobody has touched for a day, once there are enough tabs to need folding).
 * The open tab never folds, so the switcher always shows where you are.
 */
export function placeMobileSessionTabEntries(
  entries: readonly Entry[],
  now: number,
  activeTabId: string | null,
  coordinatorKey: string | null,
  frozen?: ReadonlyMap<string, Placement>
): ReadonlyMap<string, Placement> {
  const folds = entries.length >= OLDER_FOLD_MIN_TABS
  return new Map(
    entries.map((entry) => {
      // 冻结状态分组，但主对话绑定可能在抽屉打开后才到达。
      const group = mobileSessionTabEntryGroup(entry, coordinatorKey)
      const previous = frozen?.get(entry.key)
      if (previous && previous.group !== 'coordinator' && group !== 'coordinator') {
        return [entry.key, previous]
      }
      const older =
        folds &&
        group === 'other' &&
        entry.kind === 'tab' &&
        entry.tab.tab.id !== activeTabId &&
        !entry.tab.unread &&
        isAgentTab(entry.tab.tab) &&
        settled(entry.tab) &&
        entry.tab.timeAt !== null &&
        now - entry.tab.timeAt >= DAY_MS
      return [entry.key, { group, older }]
    })
  )
}

export function mobileSessionTabSections(
  entries: readonly Entry[],
  placement: ReadonlyMap<string, Placement>
) {
  const placed = entries.map((entry) => ({ entry, ...placement.get(entry.key)! }))
  return GROUP_ORDER.map((group) => ({
    group,
    entries: placed.filter((item) => item.group === group && !item.older).map((item) => item.entry),
    older: placed.filter((item) => item.group === group && item.older).map((item) => item.entry)
  })).filter((section) => section.entries.length + section.older.length > 0)
}

/**
 * Agent tabs that finished and were read: done (an idle state can be a working one gone quiet),
 * still the agent's tab rather than a shell it returned to, not pinned, not a bot's Home
 * (botAvatar), and not the open tab.
 */
export function finishedMobileSessionTabs<T extends MobileSessionTabSummary>(
  rows: readonly T[],
  activeTabId: string | null,
  coordinatorKey: string | null
): T[] {
  // 旧绑定可能只指向某个 pane 的 providerSessionId，批关时保护它所在的整个标签页。
  const coordinator = coordinatorKey
    ? workCoordinatorTab(
        rows.map((row) => row.tab),
        coordinatorKey
      )
    : null
  const protectedKey = mobileCoordinatorKey(coordinator)
  return rows.filter(
    ({ tab, dotState, unread, botAvatar }) =>
      dotState === 'done' &&
      !unread &&
      !botAvatar &&
      tab.id !== activeTabId &&
      (!protectedKey || mobileCoordinatorKey(tab) !== protectedKey) &&
      tab.type !== 'markdown' &&
      tab.type !== 'file' &&
      tab.type !== 'browser' &&
      tab.isPinned !== true &&
      isAgentTab(tab)
  )
}
