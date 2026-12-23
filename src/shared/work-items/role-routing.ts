export type RoleRoute = { agent: string; model?: string; effort?: string }

export const defaultRoleRouting = {
  coordinator: { agent: 'antigravity' },
  code: { agent: 'codex' },
  ui_design: { agent: 'antigravity' },
  ui_acceptance: { agent: 'antigravity' },
  tracking_verify: { agent: 'codex' },
  code_review: { agent: 'antigravity' }
} satisfies Record<string, RoleRoute>

type Role = keyof typeof defaultRoleRouting
export type RoleRouting = Record<Role, RoleRoute>

function isRole(value: string): value is Role {
  return Object.hasOwn(defaultRoleRouting, value)
}

export function resolveRoleRouting(overrides?: unknown): RoleRouting {
  const routes: RoleRouting = { ...defaultRoleRouting }
  if (overrides === undefined) {
    return routes
  }
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new Error('roleRouting 必须为按角色配置的对象')
  }
  for (const [role, override] of Object.entries(overrides)) {
    if (!isRole(role) || !override || typeof override !== 'object' || Array.isArray(override)) {
      throw new Error(`roleRouting.${role} 不是有效的角色配置`)
    }
    for (const [field, value] of Object.entries(override)) {
      if (
        !['agent', 'model', 'effort'].includes(field) ||
        typeof value !== 'string' ||
        !value.trim() ||
        value !== value.trim() ||
        /[\p{Cc}`]/u.test(value)
      ) {
        throw new Error(`roleRouting.${role}.${field} 配置无效`)
      }
    }
    routes[role] = { ...routes[role], ...override }
  }
  return routes
}

export function isMobileWorkspace(workspace: {
  androidSimulator?: string | null
  iosSimulator?: string | null
  repositories: { name: string; sourcePath?: string | null; worktreePath?: string | null }[]
}): boolean {
  return (
    Boolean(workspace.androidSimulator || workspace.iosSimulator) ||
    workspace.repositories.some((repo) => {
      const name = repo.name.toLowerCase()
      if (name === 'mobile') {
        return true
      }
      if (name === 'mobile-web') {
        return false
      }
      return [repo.name, repo.sourcePath, repo.worktreePath].some(
        (value) =>
          value &&
          /(?:^|[^a-z\d])(?:android|ios)(?:$|[^a-z\d])/i.test(
            value.replaceAll('iOS', 'Ios').replace(/([a-z])([A-Z])/g, '$1-$2')
          )
      )
    })
  )
}
