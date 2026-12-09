import type { ComponentProps } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { workPrStatus, type WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { statusColors, useBoardLabels } from './work-board-labels'
import type { CommandStatus } from './work-board-drop'
import type { Item } from './work-board-rpc'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'
import { currentWorkStage, nextWorkStage, workStageLabels } from './work-stage-labels'
import { Badge } from '@/components/ui/badge'

export function attentionPrs(item: Item, prs: WorkPrStatuses) {
  if (['done', 'canceled'].includes(item.display?.status ?? item.status)) {
    return []
  }
  return (item.deliverySummary?.prUrls ?? []).flatMap((raw) => {
    const pr = workPrStatus(raw, prs)
    return pr?.needsAttention ? [pr] : []
  })
}

type RowProps = {
  item: Item
  prs: WorkPrStatuses
  selected: boolean
  select: (id: string) => void
}

export function CommandRowContent({ item, prs }: Pick<RowProps, 'item' | 'prs'>) {
  const t = useTranslate()
  const { presets, statuses } = useBoardLabels()
  const status = item.display?.status ?? item.status
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const attention = attentionPrs(item, prs)
  const activeStage = currentWorkStage(item)
  const stage =
    activeStage ??
    nextWorkStage(item)?.next ??
    stages.find((id) => (item.workflowStages[id]?.status ?? 'idle') === 'idle')
  const label =
    status === 'done' || status === 'canceled'
      ? statuses[status]
      : item.autoPilotUntil
        ? t('workBoard.cockpit.autoPilot', 'Auto-pilot')
        : stage && (item.workflowPreset === 'standard' || activeStage)
          ? `${workStageLabels(t, item.workflowPreset)[stage]} · ${stages.indexOf(stage) + 1}/${stages.length}`
          : presets[item.workflowPreset]
  return (
    <span className="grid w-full min-w-0 gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden
          className={`size-1.5 shrink-0 rounded-full ${item.waiting ? statusColors.in_review : statusColors[status]}`}
        />
        <span title={item.title} className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {item.title}
        </span>
        <span className="shrink-0 font-mono text-3xs text-muted-foreground">{item.identifier}</span>
      </span>
      {attention.length > 0 && (
        <span className="flex flex-wrap gap-1 pl-3">
          {attention.some((pr) => pr.ciState === 'failing') && (
            <Badge variant="urgent">{t('workBoard.sentinel.ciFailed', 'CI failed')}</Badge>
          )}
          {attention.some((pr) => pr.reviewState === 'changes_requested') && (
            <Badge variant="warning">
              {t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
            </Badge>
          )}
        </span>
      )}
      <span title={item.liveSummary} className="truncate pl-3 text-2xs text-muted-foreground">
        {[label, item.liveSummary].filter(Boolean).join(' · ')}
      </span>
    </span>
  )
}

export function CommandRow({
  item,
  prs,
  selected,
  select,
  dragProps
}: RowProps & { dragProps?: ComponentProps<'button'> }) {
  return (
    <div data-current={selected} className="rounded-md data-[current=true]:bg-accent">
      <Button
        {...dragProps}
        size="menu"
        variant={selected ? 'ghost-on-accent-inset' : 'ghost-inset'}
        data-work-row={item.id}
        data-current={selected}
        aria-current={selected || undefined}
        onClick={() => select(item.id)}
        className={`h-auto w-full text-left ${dragProps ? 'touch-none cursor-grab' : ''}`}
      >
        <CommandRowContent item={item} prs={prs} />
      </Button>
    </div>
  )
}

function SortableCommandRow({ status, ...props }: RowProps & { status: CommandStatus }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging, isOver } =
    useSortable({
      id: props.item.id,
      data: { target: { kind: 'item', status } }
    })
  return (
    <div
      ref={setNodeRef}
      className={isDragging ? 'opacity-40' : isOver ? 'rounded-md ring-1 ring-ring' : undefined}
    >
      <CommandRow
        {...props}
        dragProps={{ ref: setActivatorNodeRef, ...attributes, ...listeners }}
      />
    </div>
  )
}

export function CommandSection({
  status,
  label,
  items,
  prs,
  selected,
  select
}: {
  status: CommandStatus
  label: string
  items: Item[]
  prs: WorkPrStatuses
  selected?: string
  select: (id: string) => void
}) {
  const t = useTranslate()
  const { setNodeRef, over } = useDroppable({
    id: status,
    data: { target: { kind: 'column', status } }
  })
  const highlighted = over?.data.current?.target.status === status
  return (
    <section
      ref={setNodeRef}
      data-work-status={status}
      className={`mb-3 rounded-md ${highlighted ? 'ring-1 ring-inset ring-ring' : ''}`}
    >
      <h2 className="flex items-center gap-2 px-2 py-1 text-2xs font-semibold text-muted-foreground">
        <span aria-hidden className={`size-1.5 rounded-full ${statusColors[status]}`} />
        {label}
      </h2>
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {items.map((item) => (
          <SortableCommandRow
            key={item.id}
            {...{ item, status, select, prs }}
            selected={item.id === selected}
          />
        ))}
      </SortableContext>
      {!items.length && (
        <div className="mx-1 rounded-md border border-dashed px-2 py-2 text-center text-2xs text-muted-foreground">
          {t('workBoard.cockpit.dropInto', 'Drop into {{status}}', { status: label })}
        </div>
      )}
    </section>
  )
}
