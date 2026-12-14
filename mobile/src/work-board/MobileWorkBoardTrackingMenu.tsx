import { useState } from 'react'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { AlertDialog } from '../ui/components/Dialog'
import { PullDownMenu } from '../ui/components/Menu'

export function MobileWorkBoardTrackingMenu({
  hasProgress,
  onSkip
}: {
  hasProgress: boolean
  onSkip: () => void
}) {
  const t = useMobileTranslation()
  const [confirmSkipTracking, setConfirmSkipTracking] = useState(false)
  function skipTracking() {
    if (hasProgress) {
      setConfirmSkipTracking(true)
    } else {
      onSkip()
    }
  }
  return (
    <>
      <PullDownMenu
        label={t('workBoard.stages.trackingActions', 'Tracking actions')}
        groups={[
          [
            {
              label: t('workBoard.stages.skipTracking', 'No tracking (skip all tracking stages)'),
              onPress: skipTracking
            }
          ]
        ]}
      />
      <AlertDialog
        visible={confirmSkipTracking}
        title={t('workBoard.stages.noTracking', 'No tracking')}
        message={t(
          'workBoard.stages.skipTrackingConfirm',
          'Tracking has already started. Marking this as “No tracking” will skip all 3 tracking stages. Continue?'
        )}
        cancelLabel={t('common.cancel', 'Cancel')}
        onCancel={() => setConfirmSkipTracking(false)}
        action={{
          label: t('workBoard.stages.skipTrackingAction', 'Skip all 3 stages'),
          onPress: () => {
            setConfirmSkipTracking(false)
            onSkip()
          }
        }}
      />
    </>
  )
}
