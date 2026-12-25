import type { KnownAppUpdate } from '../storage/app-update-preferences'

// The page bundle cannot see the native app's install source.
export const isGooglePlayInstall = false

// Web 页面不引入原生检查器，协议墙按移动端更新策略决定是否提供商店链接。
export function useWallAppUpdate(): KnownAppUpdate | null {
  return null
}
