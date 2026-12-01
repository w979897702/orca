// Which of a bot list's watched workspaces show attention. A store write re-reads only the workspaces it
// can change (the agent projection's workspace journal and keyed tab records), so a write elsewhere reads none.
import { createWorktreeActivityChangeReader } from '@/components/sidebar/workspace-card/activity/worktree-activity-changes'
import type { AppState } from '@/store/types'
import { selectLiveAgentStatusEntriesForWorktree } from '@/components/sidebar/workspace-card/activity/worktree-agent-row-selectors'
import {
  selectWorktreeActivityStatus,
  selectWorktreeTitleActivityStatus
} from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import type { WorktreeStatus } from '../../../../shared/worktree/row-display/worktree-status-rollup'

/** Title statuses that positively say an agent works or asks; an idle live shell reads `active`. */
const TITLE_WORK: ReadonlySet<WorktreeStatus> = new Set(['working', 'monitoring', 'permission'])

/** Card statuses that say nothing is going on in a workspace. */
const IDLE_STATUSES: ReadonlySet<WorktreeStatus> = new Set([
  'inactive',
  'done',
  'failed',
  'interrupted'
])

const NO_IDS: readonly string[] = []

/** Any sign a workspace is not idle: its card's status (titles and permission prompts included) or any
 *  agent pane not done, read per pane so a failed pane can't mask a working one. */
export function workspaceHasAttention(state: AppState, id: string): boolean {
  return (
    !IDLE_STATUSES.has(selectWorktreeActivityStatus(state, id)) ||
    // A working or permission title counts even where the card's dot shows a failed hook.
    TITLE_WORK.has(selectWorktreeTitleActivityStatus(state, id)) ||
    selectLiveAgentStatusEntriesForWorktree(state, id).some((entry) => entry.state !== 'done')
  )
}

/** A store selector for the watched workspaces showing attention, in watched order, the same array while
 *  the answer holds. One per list: a new watched list reads only the ids it adds. */
export function createWatchedAttentionReader(): (
  state: AppState,
  watchedIds: readonly string[]
) => readonly string[] {
  let readChanges = createWorktreeActivityChangeReader()
  let watchedList: readonly string[] = NO_IDS
  let watched = new Set<string>()
  // The watched ids with attention, correct for the state last seen.
  const attention = new Set<string>()
  let result = NO_IDS
  return (state, watchedIds) => {
    if (watchedIds.length === 0) {
      // Nothing watched reads nothing; the next list is read whole.
      watchedList = watchedIds
      if (watched.size > 0) {
        readChanges = createWorktreeActivityChangeReader()
        watched = new Set()
        attention.clear()
      }
      result = NO_IDS
      return result
    }
    const changed = readChanges(state)
    if (changed?.size === 0 && watchedIds === watchedList) {
      return result
    }
    let moved = false
    const read = (id: string): void => {
      if (workspaceHasAttention(state, id) !== attention.has(id)) {
        moved = true
        if (attention.has(id)) {
          attention.delete(id)
        } else {
          attention.add(id)
        }
      }
    }
    if (changed) {
      for (const id of changed) {
        if (watched.has(id)) {
          read(id)
        }
      }
    } else {
      watched.forEach(read)
    }
    if (watchedIds !== watchedList) {
      const next = new Set(watchedIds)
      for (const id of attention) {
        if (!next.has(id)) {
          attention.delete(id)
        }
      }
      for (const id of next) {
        if (!watched.has(id)) {
          read(id)
        }
      }
      // Same members in another order still reorders the answer.
      moved = true
      watched = next
      watchedList = watchedIds
    }
    if (moved) {
      result = attention.size === 0 ? NO_IDS : watchedIds.filter((id) => attention.has(id))
    }
    return result
  }
}
