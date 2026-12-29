import * as z from 'zod'
import type { MobileWorkBoardSnapshot } from '../../../src/shared/work-items/mobile-work-board'
import type { ReviewWindow } from '../../../src/shared/work-items/data-review'
export type VersionReviewAction = (
  version: string,
  current: () => boolean,
  close: () => void,
  window?: ReviewWindow
) => Promise<void>
type ReviewMethod =
  | 'mobileRelay.workBoard.runFactAudit'
  | 'mobileRelay.workBoard.release.runPreReviewRegression'
  | 'mobileRelay.workBoard.runDataReview'
  | 'mobileRelay.workBoard.ackDataReview'
export function versionReviewActions(
  request: (
    method: ReviewMethod | 'mobileRelay.workBoard.release.ensure',
    input: { version: string; window?: ReviewWindow }
  ) => Promise<unknown>,
  refresh: () => Promise<{ data?: MobileWorkBoardSnapshot; error: Error | null }>,
  reveal: (response: unknown, current: () => boolean, close: () => void) => Promise<void>
) {
  function run(
    method: Exclude<ReviewMethod, 'mobileRelay.workBoard.ackDataReview'>
  ): VersionReviewAction {
    return async (version, current, close, window) => {
      const result = await request(method, window ? { version, window } : { version })
      await refresh()
      await reveal(result, current, close)
    }
  }
  return {
    async onCreateRelease(version: string) {
      const { id } = z
        .object({ id: z.string().min(1) })
        .parse(await request('mobileRelay.workBoard.release.ensure', { version }))
      const { data, error } = await refresh()
      if (error) {
        throw error
      }
      return data?.items.find((item) => item.id === id)
    },
    onRunFactAudit: run('mobileRelay.workBoard.runFactAudit'),
    onRunPreReviewRegression: run('mobileRelay.workBoard.release.runPreReviewRegression'),
    onRunDataReview: run('mobileRelay.workBoard.runDataReview'),
    async onAckDataReview(version: string, window: ReviewWindow) {
      await request('mobileRelay.workBoard.ackDataReview', { version, window })
      await refresh()
    }
  }
}

export type VersionReviewActions = Partial<ReturnType<typeof versionReviewActions>>
