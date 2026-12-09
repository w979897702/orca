import path from 'node:path'
import { readFileSync } from 'node:fs'
import { writeAtomically } from './atomic-text-file.mjs'
export function workBoardPrefs(directory, workItems) {
  const prefsPath = path.join(directory, 'work-board-prefs.json')
  function normalizePins(ids, rows) {
    const existing = new Set(rows.map((item) => item.id))
    return [...new Set(ids.filter((id) => existing.has(id)))]
  }
  function getPinnedWorkIds(rows = workItems.getSnapshot().items) {
    try {
      const { pinnedWorkIds } = JSON.parse(readFileSync(prefsPath, 'utf8'))
      return normalizePins(pinnedWorkIds, rows)
    } catch (error) {
      if (error.code === 'ENOENT') {
        return []
      }
      throw error
    }
  }
  return {
    getPinnedWorkIds,
    setPinnedWorkIds(ids) {
      const pinnedWorkIds = normalizePins(ids, workItems.getSnapshot().items)
      writeAtomically(prefsPath, JSON.stringify({ pinnedWorkIds }), 0o600)
      return pinnedWorkIds
    }
  }
}
