import { boardRpc } from './work-board-rpc'
import type { ReviewWindow } from '../../../../shared/work-items/data-review'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'

export function versionReviewActions(
  refresh: () => Promise<void>,
  focus: (id: string, session: WorkBoardSession) => void
) {
  async function open(result: Promise<{ workId: string; session: WorkBoardSession }>) {
    const { workId, session } = await result
    await refresh()
    focus(workId, session)
  }
  return {
    async createRelease(version: string) {
      const item = await boardRpc('release.ensure', { version })
      await refresh()
      return item
    },
    runFactAudit: (version: string) => open(boardRpc('runFactAudit', { version })),
    runPreReviewRegression: (version: string) =>
      open(boardRpc('release.runPreReviewRegression', { version })),
    runDataReview: (version: string, window?: ReviewWindow) =>
      open(boardRpc('runDataReview', { version, window })),
    async ackDataReview(version: string, window: ReviewWindow) {
      await boardRpc('ackDataReview', { version, window })
      await refresh()
    }
  }
}

export type VersionReviewActions = ReturnType<typeof versionReviewActions>
