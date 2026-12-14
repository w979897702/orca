import { isAgentNeedsInputAlert } from './mobile-push-alert'
import type {
  HostNotificationSettings,
  NotificationSettings,
  NotificationDispatchRequest
} from './notification-settings-types'

type SourceGateSettings = HostNotificationSettings

export function notificationAlertState(
  request: Pick<NotificationDispatchRequest, 'agentState' | 'awaitingUser'>
): NotificationDispatchRequest['agentState'] {
  return request.awaitingUser ? 'blocked' : request.agentState
}

/** The desktop's per-source preferences; paired phones receive an alert only when this allows it. */
export function isNotificationSourceEnabled(
  settings: SourceGateSettings,
  source: string,
  agentState: string | undefined
): boolean {
  if (!settings.enabled) {
    return false
  }
  if (source === 'terminal-bell') {
    return settings.terminalBell
  }
  if (source !== 'agent-task-complete') {
    return true
  }
  return isAgentNeedsInputAlert(source, agentState)
    ? settings.agentNeedsInput
    : settings.agentTaskComplete
}

export function alertsOnViewedPrompts(
  settings: Pick<NotificationSettings, 'suppressWhenFocused'> | undefined
): boolean {
  return settings?.suppressWhenFocused === false
}
