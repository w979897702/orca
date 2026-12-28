import { lstatSync, rmdirSync, unlinkSync } from 'node:fs'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { mapWithConcurrencyUntilFailure } from '../../shared/concurrency/map-with-concurrency.ts'
import path from 'node:path'
import os from 'node:os'
import { assertManagedAgents, assertWorkspaceRootDeletable } from './workspace-agents.mjs'

export function assertUnshared(store, workspace, cacheOwner = null) {
  const { workspacePath, id } = workspace
  const shared = store.db
    .prepare(`WITH paths(value) AS (
      SELECT workspace_path FROM workspaces WHERE id<>?
      UNION ALL SELECT worktree_path FROM workspace_repositories WHERE workspace_id<>? AND status<>'cleaned'
      UNION ALL SELECT source_path FROM repositories
    )
    SELECT 1 FROM paths WHERE value=? OR instr(value,?)=1
    UNION ALL SELECT 1 FROM work_items WHERE workspace_id=? AND (deleted_at IS NOT NULL OR (status<>'done' AND id IS NOT ?))
    LIMIT 1`)
    .get(id, id, workspacePath, workspacePath + path.sep, id, cacheOwner)
  if (shared) {
    throw new Error('目录仍被其他工作区或仓库引用')
  }
}

async function shellRoot(store) {
  const root = store.getSettings().workspace_root
  if (
    !path.isAbsolute(root) ||
    path.resolve(root) !== root ||
    root === path.parse(root).root ||
    root === path.resolve(os.homedir())
  ) {
    return null
  }
  const realRoot = await realpath(root)
  if (realRoot === path.parse(realRoot).root || realRoot === (await realpath(os.homedir()))) {
    return null
  }
  return realRoot
}

function signature(info, agents) {
  return [info.dev, info.ino, info.mtimeMs, agents?.ino, agents?.mtimeMs].join(':')
}

async function shell(workspaces, workspacePath, root) {
  const { store, jobs } = workspaces
  if (
    !root ||
    path.dirname(workspacePath) !== root ||
    workspacePath === (await realpath(os.homedir())) ||
    (await realpath(workspacePath)) !== workspacePath
  ) {
    return null
  }
  const info = await lstat(workspacePath)
  if (!info.isDirectory() || info.uid !== process.getuid?.()) {
    return null
  }
  const names = await readdir(workspacePath)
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
  const file = path.join(workspacePath, 'AGENTS.md')
  const agents = names.length ? await lstat(file) : null
  if (agents) {
    if (!agents.isFile() || agents.nlink !== 1) {
      return null
    }
    const content = await readFile(file, 'utf8')
    assertManagedAgents(content, file)
    if (!content.includes(`（\`${id}\`）`)) {
      return null
    }
  }
  assertUnshared(store, { id, workspacePath })
  return {
    workspacePath,
    id,
    bytes: agents ? agents.blocks * 512 : 0,
    hasAgents: Boolean(agents),
    signature: signature(info, agents)
  }
}

export async function workspaceShell(workspaces, directory, root) {
  try {
    return await shell(workspaces, directory, root ?? (await shellRoot(workspaces.store)))
  } catch {
    // 用户补充、目录变化和无法判定的引用一律保留。
    return null
  }
}

export async function listShells(workspaces, signal) {
  try {
    const root = await shellRoot(workspaces.store)
    if (!root) {
      return []
    }
    const directories = (await readdir(root, { withFileTypes: true })).filter((e) =>
      e.isDirectory()
    )
    const shells = await mapWithConcurrencyUntilFailure(directories, 2, async (e) => {
      signal?.throwIfAborted()
      return workspaceShell(workspaces, path.join(root, e.name), root)
    })
    return shells.filter(Boolean)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

export async function removeShell(workspaces, expected) {
  const current = await workspaceShell(workspaces, expected.workspacePath)
  if (!current || current.id !== expected.id || current.signature !== expected.signature) {
    throw new Error('空壳目录已变化或被引用')
  }
  // 仅在实际删除前同步复核，避免在最后一次读取和删除之间让出执行权。
  if (workspaces.jobs.has(current.id) || !assertWorkspaceRootDeletable(current).exists) {
    throw new Error('空壳目录已变化或被引用')
  }
  const file = path.join(current.workspacePath, 'AGENTS.md')
  const agents = current.hasAgents ? lstatSync(file) : null
  if (
    (agents && agents.nlink !== 1) ||
    signature(lstatSync(current.workspacePath), agents) !== expected.signature
  ) {
    throw new Error('空壳目录已变化或被引用')
  }
  assertUnshared(workspaces.store, current)
  if (current.hasAgents) {
    unlinkSync(file)
  }
  rmdirSync(current.workspacePath)
}
