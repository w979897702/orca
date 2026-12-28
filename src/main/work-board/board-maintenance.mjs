import { setImmediate as yieldToBoard } from 'node:timers/promises'
import { boardItems } from './board-item-rows.mjs'
import { needsGitRefresh } from './workspace-git-status.mjs'

function watchDeletedItems(items) {
  let timer
  let retry = 0
  function schedule() {
    clearTimeout(timer)
    timer = undefined
    try {
      const at = items.nextPurgeAt()
      if (Number.isFinite(at)) {
        const delay = Math.max(at - Date.now(), retry)
        timer = setTimeout(purge, Math.min(delay, 2_147_483_647)).unref()
      }
    } catch (error) {
      console.warn('任务中心无法读取软删除到期时间', error)
    }
  }
  function purge() {
    try {
      items.purgeDeletedItems()
      retry = 0
    } catch (error) {
      // 到期项仍在队首，写锁冲突时避免立即反复尝试。
      retry = Math.min(3600_000, retry ? retry * 2 : 1000)
      console.warn('任务中心清理失败', error)
    }
    schedule()
  }
  items.onDeletionChanged = schedule
  schedule()
}

export function boardMaintenance({ cleanup, items, git, display, rows, invalidate, environments }) {
  let started = false
  let running
  let scheduled = false
  let checkPending = false
  let refreshAll = false
  const stale = new Set()
  // 重启后直接切回已绑定的会话会绕过 openCoordinator。
  async function refreshActiveAgents() {
    const candidates = items.db
      .prepare(`SELECT i.id FROM work_items i
        JOIN work_item_workspace_owners o ON o.work_item_id=i.id AND o.workspace_id=i.workspace_id
        JOIN workspaces w ON w.id=i.workspace_id
        WHERE i.deleted_at IS NULL AND i.status NOT IN ('done','canceled')
          AND w.archived_at IS NULL AND w.status='ready' AND w.branch_name!=''`)
      .all()
    for (const { id } of candidates) {
      await yieldToBoard()
      environments.refreshAgents(id)
    }
  }

  async function reconcile() {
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
      schedule()
    })
    return running
  }
  function refreshGit() {
    const all = refreshAll
    refreshAll = false
    const ids = [...stale]
    stale.clear()
    try {
      const workspaces = all
        ? items.db
            .prepare(`SELECT DISTINCT i.workspace_id AS workspaceId
          FROM work_items i JOIN workspace_repositories r ON r.workspace_id=i.workspace_id
          WHERE i.deleted_at IS NULL AND r.status!='cleaned'`)
            .all()
        : ids.map((workspaceId) => ({ workspaceId }))
      if (workspaces.length) {
        git.refresh(workspaces)
      }
    } catch (error) {
      console.warn('任务中心无法刷新 Git 状态', error)
    }
  }
  // 在途事件最多补跑一次。没有候选时既不读运行态，也不保留定时任务。
  function schedule() {
    const needed = (checkPending && !running) || refreshAll || stale.size
    if (!started || scheduled || !needed) {
      return
    }
    scheduled = true
    setImmediate(() => {
      scheduled = false
      if (refreshAll || stale.size) {
        refreshGit()
      }
      if (checkPending && !running) {
        checkPending = false
        void confirmRunning().catch((error) => console.warn('任务中心后台同步失败', error))
      }
    })
  }
  function changed(kind) {
    checkPending ||= kind !== 'git'
    refreshAll ||= kind !== 'activity'
    schedule()
  }
  function observe(projected) {
    for (const item of projected) {
      if (
        item.workspaceBinding === 'exclusive' &&
        item.status === 'pending' &&
        item.display?.runningCount
      ) {
        checkPending = true
      }
      if (item.workspaceId && item.workspaceGitStatus && needsGitRefresh(item.workspaceGitStatus)) {
        stale.add(item.workspaceId)
      }
    }
    schedule()
  }
  function purgeOrphans() {
    try {
      git.purgeOrphans()
    } catch (error) {
      console.warn('任务中心清理 Git 缓存失败', error)
    }
  }
  async function reclaim() {
    const results = []
    const candidates = items.db
      .prepare(`SELECT DISTINCT i.id FROM work_items i JOIN workspace_repositories r ON r.workspace_id=i.workspace_id
        WHERE i.status='done' AND i.deleted_at IS NULL AND i.completed_at<? AND r.status!='cleaned'`)
      .all(new Date(Date.now() - 3 * 86400000).toISOString())
    for (const { id } of candidates) {
      await yieldToBoard()
      try {
        const result = await cleanup.reclaim(items.getItem(id))
        if (result) {
          results.push({ id, status: 'cleaned', ...result })
        }
      } catch (error) {
        results.push({ id, status: 'skipped', reason: error.message })
      }
    }
    results.push(...(await cleanup.sweepShells()))
    if (results.length) {
      invalidate()
      console.info('Work 环境回收', JSON.stringify(results))
    }
    return results
  }
  async function daily() {
    try {
      await reclaim()
    } catch (error) {
      console.warn('定期回收工作区失败', error)
    } finally {
      setTimeout(daily, 86400000).unref()
    }
  }
  function start() {
    if (started) {
      return
    }
    started = true
    void cleanup.pending.resume().catch((error) => console.warn('无法恢复暂存清理', error))
    setTimeout(daily, 60000).unref()
    watchDeletedItems(items)
    purgeOrphans()
    changed('worktrees')
    void refreshActiveAgents().catch((error) => console.warn('任务中心刷新工作项指令失败', error))
  }
  return { start, reclaim, confirmRunning, changed, observe, purgeOrphans }
}
