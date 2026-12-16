import { Ellipsis } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function WorkBoardTrackingMenu({
  disabled,
  hasProgress,
  onSkip
}: {
  disabled: boolean
  hasProgress: boolean
  onSkip: () => void
}) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const trackingActions = t('workBoard.stages.trackingActions', 'Tracking actions')
  async function skipTracking() {
    if (hasProgress) {
      const confirmed = await confirm({
        title: t('workBoard.stages.noTracking', 'No tracking'),
        description: t(
          'workBoard.stages.skipTrackingConfirm',
          'Tracking has already started. Marking this as “No tracking” will skip all 3 tracking stages. Continue?'
        ),
        confirmLabel: t('workBoard.stages.skipTrackingAction', 'Skip all 3 stages'),
        ignoresOpeningGesture: true
      })
      if (!confirmed) {
        return
      }
    }
    onSkip()
  }
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size="icon-xs" variant="ghost" disabled={disabled} aria-label={trackingActions}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {trackingActions}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent data-work-popup="" align="end">
        <DropdownMenuItem disabled={disabled} onSelect={() => void skipTracking()}>
          {t('workBoard.stages.skipTracking', 'No tracking (skip all tracking stages)')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
