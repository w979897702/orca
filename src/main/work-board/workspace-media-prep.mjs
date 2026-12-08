import path from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'

export function hasMediaPrep(workspace) {
  return [
    homedir(),
    workspace.workspacePath,
    ...workspace.repositories.map((repo) => repo.worktreePath)
  ].some(
    (root) =>
      root &&
      ['.agents', '.codex', '.claude'].some((dir) =>
        existsSync(path.join(root, dir, 'skills', 'media-prep', 'SKILL.md'))
      )
  )
}
