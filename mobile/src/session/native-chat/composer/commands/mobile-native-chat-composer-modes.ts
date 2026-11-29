import type { RefObject } from 'react'
import type { TextInputInstance } from 'react-native'
import type { SlashCommandSuggestion } from '../../../../../../src/shared/native-chat/input/commands/native-chat-slash-commands'
import type { NativeChatContextUsageSummary } from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import type { MobileNativeChatSessionOptionsController } from '../../input/session-options/use-mobile-native-chat-session-options'
import type { MobileNativeChatContext } from './MobileNativeChatContextUsage'
import type { MobileNativeChatPlanSwitch } from '../attachments/MobileNativeChatComposerAttachButton'

export function mobileNativeChatComposerModes(args: {
  options: MobileNativeChatSessionOptionsController | undefined
  editing: boolean
  /** The goal mode hook's menu; `enter` is absent in a queued edit. */
  goalMenu: { hostSetsGoals: boolean; enter?: () => void } | undefined
  goalActive: boolean
  commands: readonly SlashCommandSuggestion[]
  contextUsage: NativeChatContextUsageSummary | null
  fieldRef: RefObject<TextInputInstance | null>
}): { plan?: MobileNativeChatPlanSwitch; onGoal?: () => void; context: MobileNativeChatContext } {
  const { options, goalMenu, fieldRef } = args
  const mode = options?.snapshot.find((entry) => entry.id === 'interactionMode')
  const planOn = mode?.kind.type === 'select' && mode.kind.currentValue === 'plan'
  const offersPlan =
    !args.editing &&
    options !== undefined &&
    mode?.kind.type === 'select' &&
    (planOn || options.optionSurface?.admits?.('interactionMode', 'plan') === true)
  // As picking /goal would: the agent's own /goal only where the host sets goals.
  const goalCommand = args.commands.find((command) => command.name === 'goal')
  const enterGoal =
    !args.goalActive &&
    goalMenu?.enter &&
    goalCommand &&
    (goalMenu.hostSetsGoals || goalCommand.builtin === true)
      ? goalMenu.enter
      : undefined
  return {
    ...(offersPlan
      ? {
          plan: {
            on: planOn,
            disabled: !mode.settable,
            set: (on) => options.setOption('interactionMode', on ? 'plan' : 'default')
          }
        }
      : {}),
    ...(enterGoal
      ? {
          onGoal: () => {
            enterGoal()
            fieldRef.current?.focus()
          }
        }
      : {}),
    context: { usage: args.contextUsage }
  }
}
