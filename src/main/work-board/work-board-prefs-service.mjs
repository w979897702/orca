import { reviewWindows } from '../../shared/work-items/data-review.ts'
import { normalizeVersionKey } from '../../shared/work-items/release-calendar.ts'
import path from 'node:path'
import { cachedJson } from './board-file-cache.mjs'
import { writeAtomically } from './atomic-text-file.mjs'

export function workBoardPrefs(directory, workItems) {
  const prefsPath = path.join(directory, 'work-board-prefs.json')
  function normalizePins(ids, rows) {
    const existing = new Set(rows.map((item) => item.id))
    return [...new Set(ids.filter((id) => existing.has(id)))]
  }
  const { read, invalidate } = cachedJson(prefsPath, () => ({ pinnedWorkIds: [] }))
  function update(patch) {
    writeAtomically(prefsPath, JSON.stringify({ ...read(), ...patch }), 0o600)
    invalidate()
  }
  return {
    getPinnedWorkIds(rows = workItems.getSnapshot({ summary: true }).items) {
      return normalizePins(read().pinnedWorkIds, rows)
    },
    getBoardPreferences(rows = workItems.getSnapshot({ summary: true }).items) {
      const {
        pinnedWorkIds,
        dataReviewDispatches = {},
        dataReviewAcks = {},
        mobilePinnedCollapsed = false
      } = read()
      return {
        dataReviewAcks,
        dataReviewDispatches,
        pinnedWorkIds: normalizePins(pinnedWorkIds, rows),
        mobilePinnedCollapsed
      }
    },
    setDataReviewDispatch(version, window, workId, session) {
      const key = normalizeVersionKey(version)
      const { dataReviewDispatches = {}, dataReviewAcks = {} } = read()
      if (!key || !reviewWindows.includes(window)) {
        throw new Error('版本或观察窗口无效')
      }
      if (dataReviewAcks[key]?.[window]) {
        return
      }
      dataReviewDispatches[key] = {
        ...dataReviewDispatches[key],
        [window]: { workId, session, dispatchedAt: new Date().toISOString() }
      }
      update({ dataReviewDispatches })
    },
    setDataReviewAck(version, window) {
      const key = normalizeVersionKey(version)
      if (!key || !reviewWindows.includes(window)) {
        throw new Error('版本或观察窗口无效')
      }
      const { dataReviewAcks = {}, dataReviewDispatches = {} } = read()
      if (dataReviewDispatches[key]) {
        delete dataReviewDispatches[key][window]
        if (!Object.keys(dataReviewDispatches[key]).length) {
          delete dataReviewDispatches[key]
        }
      }
      dataReviewAcks[key] = { ...dataReviewAcks[key], [window]: new Date().toISOString() }
      update({ dataReviewAcks, dataReviewDispatches })
      return dataReviewAcks
    },
    setPinnedWorkIds(ids) {
      const pinnedWorkIds = normalizePins(ids, workItems.getSnapshot({ summary: true }).items)
      update({ pinnedWorkIds })
      return pinnedWorkIds
    },
    setMobilePinnedCollapsed(mobilePinnedCollapsed) {
      update({ mobilePinnedCollapsed })
      return mobilePinnedCollapsed
    }
  }
}
