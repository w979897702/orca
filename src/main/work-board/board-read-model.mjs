import { associatePrs } from './my-open-prs-service.mjs'
import { byRecentWorkActivity } from '../../shared/work-items/work-board-session.ts'
import { addSessionTimes } from './work-board-session-activity.mjs'
import { boardItems, historySessions } from './board-item-rows.mjs'
import { boardSpaces, inspectBoardSpaces } from './board-workspaces.mjs'
import { normalizeVersionKey } from '../../shared/work-items/release-calendar.ts'

function source(read) {
  try {
    return { value: read() }
  } catch (error) {
    return { error: String(error) }
  }
}

// 实例属于单个 runtime。只有 workspace 权限且禁止共享的两个入口可以取基础数据。
export function createBoardReader({
  host,
  items,
  prefs,
  workspaces,
  display,
  rows,
  pr,
  myOpenPrs,
  docWatch,
  calendar,
  schedule
}) {
  let generation = 0
  let pending
  const stamp = () => {
    const { writes, external } = items.db
      .prepare(
        'SELECT total_changes() AS writes, data_version AS external FROM pragma_data_version'
      )
      .get()
    return `${generation}:${writes}:${external}`
  }
  async function hydrate(selected, hostRows, spaces = boardSpaces(items.db, selected)) {
    const [projected, checked] = await Promise.all([
      display(selected, hostRows, true, spaces),
      inspectBoardSpaces(spaces)
    ])
    return {
      full: pr.discovery.decorate(projected, { getWorkspace: (id) => spaces.get(id) }),
      spaces: checked
    }
  }
  async function base() {
    const mine = source(() => myOpenPrs.get())
    const prBranches = mine.value?.items.length ? new Map() : undefined
    const snapshot = items.getSnapshot({ summary: true, prBranches })
    const preferences = prefs.getBoardPreferences(snapshot.items)
    const pins = new Set(preferences.pinnedWorkIds)
    const ids = snapshot.items
      .filter((i) => !['done', 'canceled'].includes(i.status) || pins.has(i.id))
      .map((i) => i.id)
    const selected = boardItems(items, ids)
    const hostRows = await rows()
    const spaces = boardSpaces(items.db, selected)
    const result = await hydrate(selected, hostRows, spaces)
    if (prBranches) {
      const active = new Map(result.full.map((item) => [item.id, item]))
      mine.value = associatePrs(
        mine.value,
        snapshot.items.map((item) => active.get(item.id) ?? item),
        prBranches,
        spaces
      )
    }
    const settings = workspaces.getSettings()
    return {
      ...result,
      snapshot: { ...snapshot, ...preferences },
      hostRows,
      repos: workspaces.listRepositories(),
      settings,
      sources: {
        myOpenPrs: mine,
        pr: source(() => pr.get()),
        docWatch: source(() => docWatch.get(selected, (id) => spaces.get(id))),
        ...(settings.releaseManagementEnabled
          ? {
              calendar: source(() => calendar.get()),
              schedule: source(() => schedule.get(snapshot.items))
            }
          : {})
      }
    }
  }
  function shared(key) {
    if (pending?.key === key) {
      return pending.promise
    }
    const promise = base().finally(() => {
      if (pending?.promise === promise) {
        pending = undefined
      }
    })
    pending = { key, promise }
    return promise
  }
  async function orderHistory(rows, hostRows) {
    const start = rows.findIndex((item) => item.status === 'done' || item.status === 'canceled')
    if (start === -1) {
      return rows
    }
    // 仅展开历史时批量读绑定。绑定时间不代表对话时间，缺少活动记录时沿用 Work 更新时间。
    const sessions = historySessions(items.db)
    await addSessionTimes(host, hostRows, sessions)
    const latest = new Map()
    for (const { workId, updatedAt } of sessions) {
      if (updatedAt && updatedAt > (latest.get(workId) ?? '')) {
        latest.set(workId, updatedAt)
      }
    }
    const history = rows.slice(start).map((item) => {
      const at = latest.get(item.id)
      return { ...item, historySortAt: at > item.updatedAt ? at : item.updatedAt }
    })
    return [...rows.slice(0, start), ...history.sort(byRecentWorkActivity)]
  }
  async function snapshot({
    refresh,
    target,
    historyLimit = 0,
    version,
    search,
    palette,
    mobile
  } = {}) {
    if (refresh) {
      generation++
    }
    for (;;) {
      const key = stamp()
      // 在途写入可能连续推进代次，等旧读取结束后再按最新代次合并补读。
      if (pending && pending.key !== key) {
        await pending.promise.then(
          () => undefined,
          () => undefined
        )
        continue
      }
      const { snapshot: summary, hostRows, full, spaces, ...metadata } = await shared(key)
      if (stamp() !== key) {
        continue
      }
      const byId = new Map(full.map((item) => [item.id, item]))
      const allSpaces = new Map(spaces.map((space) => [space.id, space]))
      const extra = []
      let count = 0
      const ordered =
        historyLimit > 0 || search ? await orderHistory(summary.items, hostRows) : summary.items
      if (ordered !== summary.items && stamp() !== key) {
        continue
      }
      for (const item of ordered) {
        if (byId.has(item.id)) {
          continue
        }
        const visible =
          !metadata.settings.releaseManagementEnabled ||
          !version ||
          normalizeVersionKey(item.groupName ?? '') === version
        if (
          search ||
          (visible && count++ < historyLimit) ||
          item.id === target ||
          item.identifier === target
        ) {
          extra.push(item.id)
        }
      }
      if (extra.length) {
        const page = await hydrate(boardItems(items, extra), hostRows)
        if (stamp() !== key) {
          continue
        }
        for (const item of page.full) {
          byId.set(item.id, item)
        }
        for (const space of page.spaces) {
          allSpaces.set(space.id, space)
        }
      }
      const projected = ordered.map((item) => {
        const detail = byId.get(item.id)
        if (!detail) {
          return item
        }
        return item.historySortAt ? { ...detail, historySortAt: item.historySortAt } : detail
      })
      if (palette) {
        const names = Map.groupBy(
          items.db
            .prepare(`SELECT wr.workspace_id, r.name
          FROM workspace_repositories wr JOIN repositories r ON r.id=wr.repository_id
          ORDER BY r.name COLLATE NOCASE`)
            .all(),
          (r) => r.workspace_id
        )
        return {
          items: projected.map(
            ({ id, title, identifier, status, updatedAt, groupName, workspaceId }) => ({
              id,
              title,
              identifier,
              status,
              updatedAt,
              groupName: metadata.settings.releaseManagementEnabled ? groupName : null,
              repos: names.get(workspaceId)?.map((r) => r.name) ?? []
            })
          )
        }
      }
      const result = { ...summary, items: projected, generation: key }
      if (mobile) {
        return {
          ...result,
          releaseManagementEnabled: metadata.settings.releaseManagementEnabled,
          sources: metadata.sources
        }
      }
      return {
        ...result,
        sources: {
          myOpenPrs: metadata.sources.myOpenPrs,
          pr: metadata.sources.pr,
          docWatch: metadata.sources.docWatch
        },
        settings: metadata.settings,
        repos: metadata.repos,
        spaces: [...allSpaces.values()]
      }
    }
  }
  return {
    snapshot,
    invalidate() {
      generation++
    }
  }
}
