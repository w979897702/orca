import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { UsagePercentageDisplay } from '../../../../src/shared/agent-usage/display/usage-percentage-display'
import { useShellStorage } from '../../platform/shell-storage/shell-storage'
import { persistMirrored } from '../../storage/mirrored-storage-keys'

// 每台设备单独保存用量显示偏好。
export const USAGE_PERCENTAGE_DISPLAY_KEY = 'orca:usagePercentageDisplay'

function normalizeMobileUsagePercentageDisplay(value: unknown): UsagePercentageDisplay {
  return value === 'used' || value === 'remaining' ? value : 'remaining'
}

let current: UsagePercentageDisplay = normalizeMobileUsagePercentageDisplay(undefined)
let revision = 0
let writeChain: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()

function publish(next: UsagePercentageDisplay): void {
  if (next === current) {
    return
  }
  current = next
  for (const listener of listeners) {
    listener()
  }
}

async function reload(): Promise<void> {
  const loadRevision = revision
  await writeChain
  let raw: string | null
  try {
    raw = await AsyncStorage.getItem(USAGE_PERCENTAGE_DISPLAY_KEY)
  } catch {
    return
  }
  // A choice made while reading is newer than what storage held.
  if (revision === loadRevision) {
    publish(normalizeMobileUsagePercentageDisplay(raw))
  }
}

// Read once at load so the first bars a native screen draws already use the saved choice.
void reload()

export function setUsagePercentageDisplay(display: UsagePercentageDisplay): void {
  revision += 1
  publish(display)
  writeChain = writeChain
    .then(() => persistMirrored(USAGE_PERCENTAGE_DISPLAY_KEY, display))
    .catch((error: unknown) => console.warn('Usage percentage display could not be saved', error))
}

// Re-read when the first reader mounts, so a screen opened after Settings shows the saved choice.
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    void reload()
  }
  return () => {
    listeners.delete(listener)
  }
}

const read = (): UsagePercentageDisplay => current

/** 移动端默认显示剩余额度，手动选择后沿用保存的偏好。 */
export function useUsagePercentageDisplay(): UsagePercentageDisplay {
  // A page reads the app's copy, which the app republishes when Settings changes it.
  const shellStorage = useShellStorage()
  const saved = useSyncExternalStore(subscribe, read, read)
  return shellStorage === null
    ? saved
    : normalizeMobileUsagePercentageDisplay(shellStorage[USAGE_PERCENTAGE_DISPLAY_KEY])
}
