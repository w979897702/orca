export type StatusBarUsageWindow = 'weekly' | 'tightest' | '5h'

export const DEFAULT_STATUS_BAR_USAGE_WINDOW: StatusBarUsageWindow = 'weekly'

export function normalizeStatusBarUsageWindow(value: unknown): StatusBarUsageWindow {
  return value === 'weekly' || value === 'tightest' || value === '5h'
    ? value
    : DEFAULT_STATUS_BAR_USAGE_WINDOW
}
