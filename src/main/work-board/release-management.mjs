import path from 'node:path'
import { cachedJson } from './board-file-cache.mjs'

function hasData(file, check) {
  try {
    return Boolean(check(file.read()))
  } catch {
    // 单个来源损坏不应阻止读取其他来源和主机设置。
    return false
  }
}

export function releaseManagementReader(store) {
  const directory = path.dirname(store.databasePath)
  const calendar = cachedJson(path.join(directory, 'release-calendar.json'), () => ({}))
  const schedule = cachedJson(path.join(directory, 'release-schedule.json'), () => ({}))
  return (value) => {
    if (value !== undefined) {
      return value === '1'
    }
    if (process.platform === 'darwin') {
      return true
    }
    // 版本总控在旧库的预设列中兼容存为 quick_fix，实际预设在阶段元数据中。
    const work = store.db
      .prepare(`
      SELECT 1 FROM work_items WHERE deleted_at IS NULL AND (
        workflow_preset = 'release'
        OR trim(group_name) <> ''
        OR json_extract(workflow_stages_json, '$."$meta".workflowPreset') = 'release'
      ) LIMIT 1
    `)
      .get()
    if (work || store.databasePath === ':memory:') {
      return Boolean(work)
    }
    return (
      hasData(
        calendar,
        (data) =>
          data.calendarId ||
          data.versions?.length ||
          data.feishuVersions?.length ||
          data.manualVersions?.length
      ) || hasData(schedule, (data) => data.sourceUrl)
    )
  }
}
