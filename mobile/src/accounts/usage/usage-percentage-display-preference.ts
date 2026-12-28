import {
  DEFAULT_USAGE_PERCENTAGE_DISPLAY,
  normalizeUsagePercentageDisplay,
  type UsagePercentageDisplay
} from '../../../../src/shared/agent-usage/display/usage-percentage-display'
import { createStoredPreference } from '../../storage/create-stored-preference'

// 每台设备单独保存用量显示偏好。
export const USAGE_PERCENTAGE_DISPLAY_KEY = 'orca:usagePercentageDisplay'

/** Whether this phone's usage bars show the percentage used (default) or remaining. */
export const { useValue: useUsagePercentageDisplay, setValue: setUsagePercentageDisplay } =
  createStoredPreference<UsagePercentageDisplay>({
    key: USAGE_PERCENTAGE_DISPLAY_KEY,
    initial: DEFAULT_USAGE_PERCENTAGE_DISPLAY,
    decode: normalizeUsagePercentageDisplay,
    encode: String,
    saveFailedMessage: 'Usage percentage display could not be saved'
  })
