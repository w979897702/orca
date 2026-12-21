import React from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import {
  DEFAULT_STATUS_BAR_USAGE_WINDOW,
  type StatusBarUsageWindow
} from '../../../../../shared/status-bar/status-bar-usage-window'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getStatusBarUsageSections } from '../composition/status-bar-usage-sections'

export function usageChipShowsPercentage(
  p: ProviderRateLimits | null,
  mode: StatusBarUsageMode,
  t?: Translate,
  statusBarUsageWindow: StatusBarUsageWindow = DEFAULT_STATUS_BAR_USAGE_WINDOW
): boolean {
  return getStatusBarUsageSections(p, mode, t, undefined, true, statusBarUsageWindow).length > 0
}

export function UsageUnitLabel({
  display
}: {
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    display === 'used'
      ? t('auto.components.status.bar.usageUnitLabel.used', 'Used')
      : t('auto.components.status.bar.usageUnitLabel.remaining', 'Remaining')
  return <span className="text-[11px] text-muted-foreground">{label}</span>
}
