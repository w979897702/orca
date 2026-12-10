import type { ConsoleDevice } from '../../shared/work-items/device-console'

export function simulatorWindowEnabled(platform: NodeJS.Platform, env: NodeJS.ProcessEnv) {
  return (
    platform === 'darwin' &&
    env.ORCA_BACKGROUND_LAUNCH !== '1' &&
    env.ORCA_E2E_HEADLESS !== '1' &&
    env.NODE_ENV !== 'test' &&
    env.VITEST === undefined &&
    !env.ORCA_E2E_USER_DATA_DIR
  )
}

export const simulatorWindowState: {
  focus?: (key: string, devices: ConsoleDevice[]) => Promise<boolean>
  warning: string
} = { warning: '' }
