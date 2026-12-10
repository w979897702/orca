import type { ReviewWindow } from '../../../src/shared/work-items/data-review'
export type VersionReviewAction = (
  version: string,
  current: () => boolean,
  close: () => void,
  window?: ReviewWindow
) => Promise<void>
type ReviewMethod =
  | 'mobileRelay.workBoard.runFactAudit'
  | 'mobileRelay.workBoard.runDataReview'
  | 'mobileRelay.workBoard.ackDataReview'
export function versionReviewActions(
  request: (
    method: ReviewMethod,
    input: { version: string; window?: ReviewWindow }
  ) => Promise<unknown>,
  refresh: () => Promise<unknown>,
  reveal: (response: unknown, current: () => boolean, close: () => void) => Promise<void>
) {
  function run(
    method: Exclude<ReviewMethod, 'mobileRelay.workBoard.ackDataReview'>
  ): VersionReviewAction {
    return async (version, current, close, window) => {
      const result = await request(method, { version, window })
      await refresh()
      await reveal(result, current, close)
    }
  }
  return {
    onRunFactAudit: run('mobileRelay.workBoard.runFactAudit'),
    onRunDataReview: run('mobileRelay.workBoard.runDataReview'),
    async onAckDataReview(version: string, window: ReviewWindow) {
      await request('mobileRelay.workBoard.ackDataReview', { version, window })
      await refresh()
    }
  }
}
