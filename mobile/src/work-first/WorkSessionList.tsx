import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { ListSection } from '../ui/components/ListSection'
import { ListRow } from '../ui/components/ListRow'
import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import type { MobileWorkBoardItem } from '../work-board/work-board-model'
type Session = NonNullable<MobileWorkBoardItem['sessions']>[number]

export function WorkSessionList({
  item,
  disabled,
  select
}: {
  item: MobileWorkBoardItem
  disabled: boolean
  select: (session: Session) => void
}) {
  const t = useMobileTranslation()
  if (!item.sessions?.length) {
    return null
  }
  return (
    <ListSection header={t('workFirst.linked', 'Linked sessions')} variant="insetGrouped">
      {item.sessions.map((s) => {
        const kind =
          s.kind === 'terminal' ? t('workFirst.terminal', 'Terminal') : t('workFirst.chat', 'Chat')
        const status = s.waiting
          ? t('workFirst.waiting', 'Waiting for you')
          : s.running
            ? t('workFirst.running', 'Running')
            : null
        return (
          <ListRow
            key={JSON.stringify([s.worktreeId, s.kind, s.sessionId])}
            variant="twoLine"
            disabled={disabled}
            title={s.title || kind}
            subtitle={[
              s.isCoordinator && t('workFirst.coordinator', 'Coordinator'),
              s.agent ? formatAgentTypeLabel(s.agent) : kind,
              status
            ]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => select(s)}
          />
        )
      })}
    </ListSection>
  )
}
