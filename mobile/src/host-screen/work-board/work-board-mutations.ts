import {
  mobileWorkBoardSnapshot,
  type MobileWorkBoardItem
} from '../../../../src/shared/work-items/mobile-work-board'
import type { Translate } from '../../i18n/mobile-i18n'
import type { BoardChangeMethod, BoardRequestMethod } from '../../work-board/doc-watch-actions'
import type { WorkBoardWorkflowActions } from '../../work-board/work-board-workflow'
import { mutationResult } from './work-board-results'

export function workBoardMutations(
  request: (method: BoardRequestMethod, input: unknown) => Promise<unknown>,
  change: (method: BoardChangeMethod, input: unknown) => Promise<unknown>,
  items: MobileWorkBoardItem[] | undefined,
  refresh: () => Promise<unknown>,
  t: Translate
): Pick<WorkBoardWorkflowActions, 'update' | 'restoreWorkspace' | 'setPilot' | 'setStage'> {
  return {
    update: async (id, version, patch) => {
      let ifVersion = version
      if (ifVersion === undefined) {
        // 离线摘要不保存版本，只在写入前按需补读该任务。
        const snapshot = mobileWorkBoardSnapshot.parse(
          await request('mobileRelay.workBoard', { mode: 'summary', target: id })
        )
        const current = snapshot.items.find((item) => item.id === id)
        const previous = items?.find((item) => item.id === id)
        if (!current?.version || current.status !== previous?.status) {
          void refresh()
          throw new Error(t('workBoard.detail.refreshTask', 'Refresh the task and try again.'))
        }
        ifVersion = current.version
      }
      return mutationResult.parse(
        await change('mobileRelay.workBoard.update', { id, ifVersion, ...patch })
      )
    },
    restoreWorkspace: async (id) => {
      await change('mobileRelay.workBoard.workspace.restore', { id })
    },
    setPilot: async (id, untilStage) =>
      mutationResult.parse(await change('mobileRelay.workBoard.autoPilot.set', { id, untilStage })),
    setStage: async (item, stage, status) => {
      await change('mobileRelay.workBoard.stage.set', {
        id: item.id,
        stage,
        status,
        ifStageUpdatedAt: item.workflowStages?.[stage]?.updatedAt ?? null
      })
    }
  }
}
