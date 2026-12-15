import type { z } from 'zod'
import type {
  mobileLinkedSession,
  MobileWorkBoardItem
} from '../../../../../shared/work-items/mobile-work-board'
import {
  byRecentSessionActivity,
  workSessionKey
} from '../../../../../shared/work-items/work-board-session'

export function projectSessions(
  orcaSessions: z.infer<typeof mobileLinkedSession>[] | undefined | null,
  orcaCoordinator: string | null | undefined,
  waitingPrompts: MobileWorkBoardItem['waitingPrompts']
) {
  return orcaSessions
    ?.map(({ createdAt, ...s }) => ({
      ...s,
      running: s.running === true,
      title: s.title ?? '',
      updatedAt: s.updatedAt ?? createdAt,
      isCoordinator: workSessionKey(s) === orcaCoordinator,
      waiting:
        s.waiting ||
        (waitingPrompts?.some(
          (p) => p.worktreeId === s.worktreeId && workSessionKey(p) === workSessionKey(s)
        ) ??
          false)
    }))
    .sort(
      (a, b) =>
        byRecentSessionActivity(a, b) ||
        a.worktreeId.localeCompare(b.worktreeId) ||
        workSessionKey(a).localeCompare(workSessionKey(b))
    )
}
