import { boardItems } from './board-item-rows.mjs'

export function boardMaintenance({ items, git, display, rows, invalidate }) {
  let running
  async function reconcile() {
    const workspaces = items.db
      .prepare(`SELECT DISTINCT i.workspace_id AS workspaceId
      FROM work_items i JOIN workspace_repositories r ON r.workspace_id=i.workspace_id
      WHERE i.deleted_at IS NULL AND r.status!='cleaned'`)
      .all()
    if (workspaces.length) {
      git.refresh(workspaces)
    }
    const candidates = items.db
      .prepare(`SELECT i.id FROM work_items i
      JOIN work_item_workspace_owners w ON w.work_item_id=i.id AND w.workspace_id=i.workspace_id
      WHERE i.deleted_at IS NULL AND i.status='pending'`)
      .all()
    if (!candidates.length) {
      return
    }
    const selected = boardItems(
      items,
      candidates.map((i) => i.id)
    )
    for (const item of await display(selected, await rows())) {
      if (!item.display.runningCount) {
        continue
      }
      try {
        items.updateItem(
          item.id,
          { status: 'in_progress' },
          { ifVersion: item.version, actorType: 'system' }
        )
        invalidate()
      } catch (error) {
        if (error.code !== 'VERSION_CONFLICT') {
          console.warn(`任务看板无法将 ${item.identifier} 从搁置转为执行中`, error)
        }
      }
    }
  }
  function confirmRunning() {
    running ??= reconcile().finally(() => {
      running = undefined
    })
    return running
  }
  function start() {
    function purge() {
      try {
        items.purgeDeletedItems()
        git.purgeOrphans()
      } catch (error) {
        console.warn('任务中心定期清理失败', error)
      }
    }
    const refresh = () =>
      void confirmRunning().catch((error) => console.warn('任务中心后台同步失败', error))
    purge()
    refresh()
    setInterval(purge, 3600_000).unref()
    setInterval(refresh, 15_000).unref()
  }
  return { start, confirmRunning }
}
