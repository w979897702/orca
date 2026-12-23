import { lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { assertWorkspaceRootDeletable } from './workspace-agents.mjs'

export function assertUnshared(store, workspace) {
  const { workspacePath, id } = workspace
  const shared = store.db
    .prepare(`WITH paths(value) AS (
      SELECT workspace_path FROM workspaces WHERE id<>?
      UNION ALL SELECT worktree_path FROM workspace_repositories WHERE workspace_id<>? AND status<>'cleaned'
      UNION ALL SELECT source_path FROM repositories
    )
    SELECT 1 FROM paths WHERE value=? OR instr(value,?)=1
    UNION ALL SELECT 1 FROM work_items WHERE workspace_id=? AND (status<>'done' OR deleted_at IS NOT NULL)
    LIMIT 1`)
    .get(id, id, workspacePath, workspacePath + path.sep, id)
  if (shared) {
    throw new Error('目录仍被其他工作区或仓库引用')
  }
}

function shellRoot(store) {
  const root = store.getSettings().workspace_root
  if (
    !path.isAbsolute(root) ||
    path.resolve(root) !== root ||
    root === path.parse(root).root ||
    root === path.resolve(os.homedir())
  ) {
    return null
  }
  const realRoot = realpathSync.native(root)
  if (realRoot === path.parse(realRoot).root || realRoot === realpathSync.native(os.homedir())) {
    return null
  }
  return realRoot
}

function shell(workspaces, workspacePath, root) {
  const { store, jobs } = workspaces
  if (
    !root ||
    path.dirname(workspacePath) !== root ||
    workspacePath === realpathSync.native(os.homedir()) ||
    realpathSync.native(workspacePath) !== workspacePath
  ) {
    return null
  }
  const info = lstatSync(workspacePath)
  if (!info.isDirectory() || info.uid !== process.getuid?.()) {
    return null
  }
  const names = readdirSync(workspacePath)
  if (names.length > 1 || (names.length && names[0] !== 'AGENTS.md')) {
    return null
  }
  const row = store.db
    .prepare('SELECT id FROM workspaces WHERE workspace_path=?')
    .get(workspacePath)
  const id = row?.id ?? path.basename(workspacePath)
  const workspace = store.getWorkspace(id)
  if (jobs.has(id)) {
    return null
  }
  if (workspace) {
    if (
      workspace.workspacePath !== workspacePath ||
      !workspace.branchName ||
      workspace.repositories.some((repo) => repo.status !== 'cleaned')
    ) {
      return null
    }
    if (!workspace.archivedAt && !workspace.repositories.length) {
      return null
    }
    if (
      !workspace.archivedAt &&
      !store.db
        .prepare(
          "SELECT 1 FROM work_items WHERE workspace_id=? AND status='done' AND deleted_at IS NULL"
        )
        .get(id)
    ) {
      return null
    }
  } else if (
    !/^work-\d+-[a-f0-9]{8}$/.test(id) ||
    !names.length ||
    store.db.prepare('SELECT 1 FROM work_items WHERE workspace_id=?').get(id)
  ) {
    return null
  }
  assertUnshared(store, { id, workspacePath })
  if (!assertWorkspaceRootDeletable({ workspacePath }).exists) {
    return null
  }
  const file = path.join(workspacePath, 'AGENTS.md')
  const agents = names.length && lstatSync(file)
  if (agents && (agents.nlink !== 1 || !readFileSync(file, 'utf8').includes(`（\`${id}\`）`))) {
    return null
  }
  return {
    workspacePath,
    id,
    bytes: agents ? agents.blocks * 512 : 0,
    hasAgents: Boolean(agents),
    signature: [info.dev, info.ino, info.mtimeMs, agents?.ino, agents?.mtimeMs].join(':')
  }
}

export function workspaceShell(workspaces, directory) {
  try {
    return shell(workspaces, directory, shellRoot(workspaces.store))
  } catch {
    // 用户补充、目录变化和无法判定的引用一律保留。
    return null
  }
}

export function listShells(workspaces) {
  try {
    const root = shellRoot(workspaces.store)
    if (!root) {
      return []
    }
    return readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => workspaceShell(workspaces, path.join(root, e.name)))
      .filter(Boolean)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

export function removeShell(workspaces, expected) {
  const current = workspaceShell(workspaces, expected.workspacePath)
  if (!current || current.id !== expected.id || current.signature !== expected.signature) {
    throw new Error('空壳目录已变化或被引用')
  }
  if (current.hasAgents) {
    unlinkSync(path.join(current.workspacePath, 'AGENTS.md'))
  }
  rmdirSync(current.workspacePath)
}
