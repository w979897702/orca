export const deliveryScopes = ['client', 'fullstack', 'server'] as const
export type DeliveryScope = (typeof deliveryScopes)[number]
export const defaultDeliveryScope: DeliveryScope = 'client'

export function normalizeDeliveryScope(value: unknown): DeliveryScope {
  return value === 'server' || value === 'fullstack' ? value : defaultDeliveryScope
}

export function scopeRepositoryIds(
  scope: DeliveryScope,
  repos: { id: string; name: string }[],
  selected: string[] = []
) {
  return repos
    .filter((repo) => {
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
    '仅服务端（server）。授权修改 platform 和 idl，不修改客户端。数据库变更须在编写代码或迁移脚本前单独取得用户确认。'
}
