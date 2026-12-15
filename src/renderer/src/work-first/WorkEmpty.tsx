import { useTranslate } from '@/i18n/use-translate'
import { Plus, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
export function WorkEmpty({
  empty,
  decisionsOnly,
  needle,
  history,
  openIntake,
  create
}: {
  empty: boolean
  decisionsOnly: boolean
  needle: string
  history: boolean
  openIntake: () => void
  create: () => void
}) {
  const t = useTranslate()
  return (
    <div className="m-auto flex flex-col items-center gap-3">
      <p className="text-sm text-muted-foreground">
        {empty
          ? t('workBoard.cockpit.empty', 'Create your first Work to get started.')
          : decisionsOnly && !needle
            ? t('workBoard.inbox.empty', 'All clear. No tasks are waiting for your decision.')
            : !needle && history
              ? t('workBoard.cockpit.historyOnly', 'Expand History to view finished work.')
              : t('components.native-chat.find.noResults', 'No results')}
      </p>
      {empty && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={openIntake}>
            <Zap />
            {t('workBoard.intake.title', 'Quick intake')}
          </Button>
          <Button size="sm" onClick={create}>
            <Plus />
            {t('workBoard.native.newWork', 'New Work')}
          </Button>
        </div>
      )}
    </div>
  )
}
