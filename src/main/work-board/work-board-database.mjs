import { backup, DatabaseSync } from 'node:sqlite'
import { existsSync, statSync } from 'node:fs'
import { link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { ControlCenterStore } from './control-center-store.mjs'
import { WorkItemStore } from './work-item-store.mjs'
import { readLocalConfig } from './local-config.mjs'
import { defaultRoleRouting } from '../../shared/work-items/role-routing.ts'

function openStores(filename, config) {
  const store = new ControlCenterStore({
    databasePath: filename,
    workspaceRoot: config.workspaceRoot
  })
  try {
    return { store, items: new WorkItemStore({ databasePath: filename, db: store.db }) }
  } catch (error) {
    store.close()
    throw error
  }
}

async function publish(source, target) {
  try {
    await link(source, target)
  } catch (error) {
    if (error.code !== 'EEXIST') {
      throw error
    }
  }
}

function boardDatabasePath(userData) {
  return (
    process.env.ORCA_WORK_BOARD_DATABASE_PATH ||
    path.join(userData, 'work-board', 'control-center.db')
  )
}

// 通知不应触发看板初始化或迁移，尚未创建看板时仍按普通工作区合并。
export function readNotificationBindings(userData) {
  const filename = boardDatabasePath(userData)
  if (!existsSync(filename)) {
    return []
  }
  const db = new DatabaseSync(filename, { readOnly: true, timeout: 0 })
  try {
    return db
      .prepare(`SELECT i.id, w.workspace_path AS directory, s.worktree_id AS worktreeId,
      s.kind, s.session_id AS sessionId
      FROM work_items i LEFT JOIN workspaces w ON w.id=i.workspace_id
      LEFT JOIN work_item_orca_sessions s ON s.work_item_id=i.id
      WHERE i.deleted_at IS NULL ORDER BY i.updated_at DESC, i.id`)
      .all()
  } finally {
    db.close()
  }
}

// 归档判定不能触发看板初始化、数据库迁移或后台维护。
export function readArchivedWorkspaces(userData, sessionId, tree) {
  const db = new DatabaseSync(boardDatabasePath(userData), { readOnly: true, timeout: 0 })
  try {
    const rows = db
      .prepare(`SELECT s.worktree_id, w.id, w.archived_at
        FROM work_item_orca_sessions s JOIN work_items i ON i.id=s.work_item_id
        LEFT JOIN workspaces w ON w.id=i.workspace_id
        WHERE s.kind='chat' AND s.session_id=? AND i.deleted_at IS NULL`)
      .all(sessionId)
    if (!rows.length || rows.some((r) => r.worktree_id !== tree || !r.archived_at || !r.id)) {
      return null
    }
    return rows.map((r) => String(r.id))
  } finally {
    db.close()
  }
}

export async function openWorkBoardDatabase(
  userData,
  {
    databasePath = boardDatabasePath(userData),
    legacyPath = path.join(
      os.homedir(),
      'Library',
      'Application Support',
      'Codex Control Center',
      'control-center.db'
    ),
    configPaths = [
      path.join(
        process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
        'codex-control-center',
        'local-config.json'
      ),
      path.join(
        os.homedir(),
        'Desktop',
        'code',
        'codex-control-center',
        '.data',
        'local-config.json'
      )
    ]
  } = {}
) {
  const directory = path.dirname(databasePath)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const configFile = path.join(directory, 'local-config.json')
  const stage = await mkdtemp(path.join(directory, '.initialize-'))
  try {
    if (!existsSync(configFile)) {
      const config = readLocalConfig(
        configPaths.find((filename) => existsSync(filename)) || configFile
      )
      const temp = path.join(stage, 'config.json')
      await writeFile(temp, JSON.stringify(config), { mode: 0o600 })
      await publish(temp, configFile)
    }
    const config = readLocalConfig(configFile)
    config.roleRouting =
      readLocalConfig(path.join(directory, 'config.json')).roleRouting ??
      config.roleRouting ??
      defaultRoleRouting
    if (!existsSync(databasePath)) {
      const temp = path.join(stage, 'control-center.db')
      if (existsSync(legacyPath)) {
        const source = new DatabaseSync(legacyPath, { readOnly: true })
        try {
          await backup(source, temp)
        } finally {
          source.close()
        }
      }
      const { store } = openStores(temp, config)
      store.close()
      await publish(temp, databasePath)
      await rm(temp)
    }
    if (existsSync(legacyPath)) {
      const old = statSync(legacyPath),
        target = statSync(databasePath)
      if (old.dev === target.dev && old.ino === target.ino) {
        throw new Error('Orca 数据库不能指向旧任务中心数据库')
      }
    }
    return { ...openStores(databasePath, config), config }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
