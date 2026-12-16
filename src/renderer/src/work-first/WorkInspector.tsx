import { AlignLeft, ClipboardCheck, MessageSquare, Monitor, NotebookText } from 'lucide-react'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import type { Item, Workspace } from '@/components/work-board/work-board-rpc'
import { useBoardLabels } from '@/components/work-board/work-board-labels'
import { useWorkVersionLabel } from '@/components/work-board/work-board-release-calendar'
import { workDocUpdates } from '../../../shared/work-items/doc-watch'

export function WorkInspectorNav({ direct }: { direct: boolean }) {
  const t = useTranslate()
  const sections = [
    { key: 'stages', label: t('workFirst.stages', 'Stages'), Icon: AlignLeft },
    { key: 'overview', label: t('workBoard.native.overview', 'Overview'), Icon: NotebookText },
    { key: 'sessions', label: t('workBoard.native.sessions', 'Sessions'), Icon: MessageSquare },
    { key: 'environment', label: t('workBoard.native.environment', 'Environment'), Icon: Monitor },
    {
      key: 'delivery',
      label: t('workBoard.delivery.title', 'Delivery sheet'),
      Icon: ClipboardCheck
    }
  ]
  return (
    <div data-work-nav="">
      <TabsList className="w-full">
        {sections
          .filter(({ key }) => !direct || (key !== 'stages' && key !== 'delivery'))
          .map(({ key, label, Icon }) => (
            <TabsTrigger key={key} value={key} title={label} className="min-w-0">
              <Icon aria-hidden />
              <span className="max-w-full truncate">{label}</span>
            </TabsTrigger>
          ))}
      </TabsList>
    </div>
  )
}

export function WorkFacts({ item, workspace }: { item: Item; workspace?: Workspace }) {
  const t = useTranslate()
  const { reviews } = useBoardLabels()
  const version = useWorkVersionLabel(item.groupName)
  const updates = workDocUpdates(item, item.docWatch)
  const rows: [string, string | null | undefined, boolean?][] = [
    [t('workBoard.calendar.version', 'Version'), version],
    [t('workBoard.native.workBranch', 'Work branch'), workspace?.branchName],
    [
      t('workBoard.sentinel.watch', 'Document watch'),
      updates.length
        ? t('workBoard.docWatch.summary', 'Updated documents: {{total}}', { total: updates.length })
        : null,
      true
    ],
    [
      t('workBoard.native.assignee', 'Assignee'),
      item.assignee === 'user' ? t('workBoard.native.user', 'User') : 'Agent'
    ],
    [t('workBoard.native.crossReviewMode', 'Cross-review'), reviews[item.crossReviewMode]]
  ]
  return (
    <section>
      <h3 data-work-caption="">{t('workFirst.factsLabel', 'Key properties')}</h3>
      <dl data-work-card="facts">
        {rows.map(
          ([label, value, updated]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd data-work-update={updated} className="truncate" title={value}>
                  {value}
                </dd>
              </div>
            )
        )}
      </dl>
    </section>
  )
}
