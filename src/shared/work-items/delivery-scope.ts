export const deliveryScopes = ['client', 'fullstack', 'server', 'custom'] as const
export type DeliveryScope = (typeof deliveryScopes)[number]
export const defaultDeliveryScope: DeliveryScope = 'client'

export function normalizeDeliveryScope(value: unknown): DeliveryScope {
  return deliveryScopes.find((scope) => scope === value) ?? defaultDeliveryScope
}

const clientRepositories = new Set([
  'mobile',
  'mobile-android-ui',
  'mobile-ios-ui',
  'mobile-ios',
  'mobile-web'
])

export function isClientRepository(name: string) {
  return clientRepositories.has(name.toLowerCase())
}

export function effectiveDeliveryScope(
  scope: unknown,
  repositories?: readonly { name: string }[]
): DeliveryScope {
  const normalized = normalizeDeliveryScope(scope)
  return normalized === 'client' &&
    repositories?.length &&
    !repositories.some((repo) => isClientRepository(repo.name))
    ? 'custom'
    : normalized
}

export function requiresTracking(scope?: DeliveryScope) {
  return scope !== 'server' && scope !== 'custom'
}

export function scopeRepositoryIds(
  scope: DeliveryScope,
  repos: { id: string; name: string }[],
  selected: string[] = []
) {
  return repos
    .filter((repo) => {
      if (scope === 'custom') {
        return selected.includes(repo.id)
      }
      switch (repo.name.toLowerCase()) {
        case 'mobile':
          return scope !== 'server'
        case 'platform':
          return scope !== 'client'
        default:
          return selected.includes(repo.id)
      }
    })
    .map((repo) => repo.id)
}

export const scopeBoundary = {
  client: '仅客户端（client）。只修改客户端代码，platform 仅限只读核对接口，严禁修改。',
  fullstack:
    '客户端 + 服务端（fullstack）。授权修改 mobile、platform 和 idl，先交付服务端，再联调客户端。数据库变更须在编写代码或迁移脚本前单独取得用户确认。',
  server:
    '仅服务端（server）。授权修改 platform 和 idl，不修改客户端。数据库变更须在编写代码或迁移脚本前单独取得用户确认。',
  custom:
    '按所选仓库（custom）。仅修改当前 Work 关联仓库内的代码，按目标仓库自身规范实现、验证与交付。数据库变更须在编写代码或迁移脚本前单独取得用户确认。'
}
