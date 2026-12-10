import { normalizeVersionKey } from '../../shared/work-items/release-calendar.ts'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { writeAtomically } from './atomic-text-file.mjs'

export function workBoardPrefs(directory, workItems) {
  const prefsPath = path.join(directory, 'work-board-prefs.json')
  function normalizePins(ids, rows) {
    const existing = new Set(rows.map((item) => item.id))
    return [...new Set(ids.filter((id) => existing.has(id)))]
  }
  function read() {
    try {
      return JSON.parse(readFileSync(prefsPath, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { pinnedWorkIds: [] }
      }
      throw error
    }
  }
  function update(patch) {
    writeAtomically(prefsPath, JSON.stringify({ ...read(), ...patch }), 0o600)
  }
  return {
    getPinnedWorkIds(rows = workItems.getSnapshot().items) {
      return normalizePins(read().pinnedWorkIds, rows)
    },
    getBoardPreferences(rows = workItems.getSnapshot().items) {
      const { pinnedWorkIds, dataReviewAcks = {}, mobilePinnedCollapsed = false } = read()
      return {
        dataReviewAcks,
        pinnedWorkIds: normalizePins(pinnedWorkIds, rows),
        mobilePinnedCollapsed
      }
    },
    setDataReviewAck(version, window) {
      const key = normalizeVersionKey(version)
      if (!key || !['t3', 't7'].includes(window)) {
        throw new Error('版本或观察窗口无效')
      }
      const { dataReviewAcks = {} } = read()
      dataReviewAcks[key] = { ...dataReviewAcks[key], [window]: new Date().toISOString() }
      update({ dataReviewAcks })
      return dataReviewAcks
    },
    setPinnedWorkIds(ids) {
      const pinnedWorkIds = normalizePins(ids, workItems.getSnapshot().items)
      update({ pinnedWorkIds })
      return pinnedWorkIds
    },
    setMobilePinnedCollapsed(mobilePinnedCollapsed) {
      update({ mobilePinnedCollapsed })
      return mobilePinnedCollapsed
    }
  }
}
