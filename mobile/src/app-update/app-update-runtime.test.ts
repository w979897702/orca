import { afterEach, expect, it, vi } from 'vitest'

const { platform, cached } = vi.hoisted(() => ({
  platform: { OS: 'ios' },
  cached: { version: '0.0.82', url: 'https://example.invalid/update' }
}))

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.0.81', android: { package: 'com.stably.orca.mobile' } } }
}))
vi.mock('expo-linking', () => ({}))
vi.mock('react-native', () => ({
  Platform: platform,
  AppState: { addEventListener: () => ({ remove() {} }) }
}))
vi.mock('../../modules/orca-play-store-presence/src', () => ({ OrcaPlayStorePresence: null }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    multiGet: async (keys: string[]) =>
      keys.map((key) => [key, key === 'orca:appUpdate:latest' ? JSON.stringify(cached) : null])
  }
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it.each(['ios', 'android'])('%s 启动及手动检查均不请求官方更新，也不暴露旧缓存', async (os) => {
  platform.OS = os
  const requests: unknown[] = []
  vi.stubGlobal('fetch', async (input: unknown) => {
    requests.push(input)
    throw new Error('不应访问官方更新源')
  })
  const { loadAppUpdatePreferences } = await import('../storage/app-update-preferences')
  expect((await loadAppUpdatePreferences()).latest).toEqual(cached)
  const {
    resolveAppUpdateSource,
    canCheckForAppUpdates,
    appUpdateChecker,
    isRetiredGithubAndroidApp
  } = await import('./app-update-runtime')
  expect(resolveAppUpdateSource()).toBeNull()
  expect(canCheckForAppUpdates).toBe(false)
  expect(isRetiredGithubAndroidApp).toBe(false)
  const stop = appUpdateChecker.start()
  try {
    expect(await appUpdateChecker.checkNow()).toBe('failed')
    expect(appUpdateChecker.getSnapshot()).toMatchObject({ available: null, checking: false })
    expect(requests).toEqual([])
  } finally {
    stop()
  }
})
