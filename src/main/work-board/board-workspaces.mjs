import { batches } from './board-item-rows.mjs'
import { mapWorkspace, mapWorkspaceRepository } from './control-center-store.mjs'
import { inspectBoardDirectory } from './workspace-worktree-inspection.mjs'

export function boardSpaces(db, items) {
  const ids = [...new Set(items.map((i) => i.workspaceId).filter(Boolean))]
  return new Map(
    batches(ids, (marks, batch) => {
      const select = (sql) => db.prepare(sql).all(...batch)
      const group = (sql) => Map.groupBy(select(sql), (row) => row.workspace_id)
      const repos =
        group(`SELECT wr.*, r.name, r.remote_url, r.default_branch, r.source_path, r.source_type
      FROM workspace_repositories wr JOIN repositories r ON r.id = wr.repository_id
      WHERE wr.workspace_id IN (${marks}) ORDER BY r.name COLLATE NOCASE`)
      const resources = group(`SELECT workspace_id, id, name, url, sort_order AS sortOrder,
       created_at AS createdAt, updated_at AS updatedAt FROM workspace_resources
       WHERE workspace_id IN (${marks}) ORDER BY sort_order, created_at`)
      const bases =
        group(`SELECT workspace_id, repository_id AS repositoryId, base_branch AS baseBranch
      FROM workspace_repository_bases WHERE workspace_id IN (${marks})`)
      return select(`SELECT * FROM workspaces WHERE id IN (${marks})`).map((row) => [
        row.id,
        {
          ...mapWorkspace(row),
          repositories: (repos.get(row.id) ?? []).map(mapWorkspaceRepository),
          resources: (resources.get(row.id) ?? []).map(
            ({ workspace_id: _id, ...resource }) => resource
          ),
          repositoryBases: (bases.get(row.id) ?? []).map(({ repositoryId, baseBranch }) => ({
            repositoryId,
            baseBranch
          }))
        }
      ])
    })
  )
}

export async function inspectBoardSpaces(spaces) {
  const pending = spaces.values()
  const checked = []
  async function inspect() {
    for (const space of pending) {
      checked.push(
        space.archivedAt
          ? { ...space, directoryChecked: false }
          : await inspectBoardDirectory(space)
      )
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, spaces.size) }, inspect))
  return checked.sort(
    (a, b) =>
      a.sortOrder - b.sortOrder ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.id.localeCompare(b.id)
  )
}
