import type { MobileWorkBoardItem } from '../../../src/shared/work-items/mobile-work-board'
export type DocWatchAction = (
  id: string,
  action: 'review' | 'refresh' | 'ack' | 'mute' | 'unmute',
  url: string | undefined,
  current: () => boolean,
  latest?: { version: string; comments?: string }
) => Promise<void>
type DocWatchMethod =
  | 'mobileRelay.workBoard.docWatch.ack'
  | 'mobileRelay.workBoard.docWatch.setMuted'
  | 'mobileRelay.workBoard.docWatch.refresh'
export type BoardChangeMethod =
  | 'mobileRelay.workBoard.myOpenPrs.refresh'
  | 'mobileRelay.workBoard.update'
  | 'mobileRelay.workBoard.workspace.restore'
  | DocWatchMethod
  | 'mobileRelay.workBoard.runDataReview'
  | 'mobileRelay.workBoard.ackDataReview'
  | 'mobileRelay.workBoard.runFactAudit'
  | 'mobileRelay.workBoard.release.runPreReviewRegression'
  | 'mobileRelay.workBoard.todos.change'
  | 'mobileRelay.workBoard.stage.set'
  | 'mobileRelay.workBoard.stage.run'
  | 'mobileRelay.workBoard.autoPilot.set'
export type BoardRequestMethod =
  | 'mobileRelay.workBoard'
  | 'mobileRelay.workBoard.todos.list'
  | 'mobileRelay.workBoard.read'
  | 'mobileRelay.workBoard.pins.set'
  | 'mobileRelay.workBoard.create'
  | BoardChangeMethod
  | 'mobileRelay.workBoard.coordinatorChoices'
  | 'mobileRelay.workBoard.openCoordinator'
export function docWatchAction(
  change: (method: DocWatchMethod, input: unknown) => Promise<unknown>,
  review: (id: string, current: () => boolean) => Promise<void>
): DocWatchAction {
  return async (workId, action, url, current, latest) => {
    if (action === 'review') {
      await review(workId, current)
    } else if (action === 'refresh') {
      await change('mobileRelay.workBoard.docWatch.refresh', { targets: [workId], force: true })
    } else if (action === 'ack') {
      await change('mobileRelay.workBoard.docWatch.ack', {
        workId,
        url,
        expectedVersion: latest?.version ?? null,
        expectedComments: latest?.comments ?? null
      })
    } else {
      await change('mobileRelay.workBoard.docWatch.setMuted', {
        workId,
        url,
        muted: action === 'mute'
      })
    }
  }
}

export type MobileSentinelActions = {
  onRefreshPrs?: () => Promise<void>
  onDocAction?: DocWatchAction
  onRepair?: (
    item: MobileWorkBoardItem,
    url: string,
    action: 'fix_ci' | 'address_review',
    current: () => boolean
  ) => Promise<void>
}
