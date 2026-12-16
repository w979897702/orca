import { useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  releaseCalendarDay,
  releaseMilestones
} from '../../../../shared/work-items/release-calendar'
import { workPrUrls } from '../../../../shared/work-items/pr-status'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { milestoneLabels } from './work-board-release-calendar'
import { Action } from './work-board-actions'
import type { Item } from './work-board-rpc'

type Row = BoardVersion<Item>
export function useReleaseFilters(row: Row) {
  const t = useTranslate()
  const [filter, setFilter] = useState('all')
  const items = row.requirements
  const filters = [
    { id: 'all', label: t('workBoard.calendar.all', 'All'), items },
    {
      id: 'open',
      label: t('workFirst.incomplete', 'Incomplete'),
      items: items.filter((i) => !['done', 'canceled'].includes(i.display?.status ?? i.status))
    },
    {
      id: 'decision',
      label: t('workBoard.calendar.awaitingDecision', 'Awaiting decision'),
      items: items.filter((i) => needsWorkDecision(i))
    },
    {
      id: 'risk',
      label: t('workBoard.calendar.withRisk', 'With risks'),
      items: items.filter((i) => i.deliverySummary?.risks?.length)
    },
    {
      id: 'done',
      label: t('workBoard.native.done', 'Done'),
      items: items.filter((i) => (i.display?.status ?? i.status) === 'done')
    }
  ]
  return {
    filters,
    filter,
    setFilter,
    visible: filters.find((f) => f.id === filter)?.items ?? items
  }
}

export function ReleaseFilters({
  row,
  filters,
  filter,
  setFilter
}: { row: Row } & Omit<ReturnType<typeof useReleaseFilters>, 'visible'>) {
  const t = useTranslate()
  async function copy() {
    const milestones = milestoneLabels(t)
    const lines = [
      `## ${row.entry?.label ?? row.label} · ${releaseCalendarDay()}`,
      `- ${t('workBoard.native.done', 'Done')} / ${t('workBoard.calendar.total', 'Total')} ${row.done}/${row.total}`
    ]
    for (const key of releaseMilestones) {
      const date = row.entry?.[`${key}Date`]
      if (date) {
        lines.push(`- ${milestones[key]} ${date}`)
      }
    }
    for (const { id, label, items } of filters.slice(1, -1)) {
      lines.push('', `### ${label} (${items.length})`)
      for (const item of items) {
        lines.push(`- ${item.identifier} ${item.title}`)
        if (id === 'risk') {
          for (const risk of item.deliverySummary?.risks ?? []) {
            lines.push(`  - ${risk}`)
          }
        }
      }
    }
    lines.push('', `### ${t('workBoard.delivery.pr', 'Pull requests')}`)
    for (const item of row.requirements) {
      for (const url of workPrUrls(item)) {
        lines.push(`- ${item.identifier} ${url}`)
      }
    }
    await window.api.ui.writeClipboardText(lines.join('\n'))
    toast.success(t('workBoard.calendar.copied', 'Copied'))
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {filters.map(({ id, label, items }) => (
        <Button
          size="xs"
          key={id}
          variant={filter === id ? 'default' : 'outline'}
          aria-pressed={filter === id}
          onClick={() => setFilter(id)}
        >
          {label} <strong className="tabular-nums">{items.length}</strong>
        </Button>
      ))}
      <Badge variant="compactOutline">
        {t('workBoard.calendar.reviewPassed', 'Review passed')} {row.reviewed}
      </Badge>
      <Badge variant="compactOutline">
        {t('workBoard.calendar.withPr', 'With PRs')} {row.withPr}
      </Badge>
      <Action
        size="xs"
        className="ml-auto"
        run={copy}
        disabled={row.requirements.some((i) => i.summaryOnly)}
      >
        <Copy />
        {t('workFirst.copyFreeze', 'Copy freeze summary')}
      </Action>
    </div>
  )
}
