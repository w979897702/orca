import { trackBoardUsage, type Item } from './work-board-rpc'
import { workDocUpdates } from '../../../../shared/work-items/doc-watch'
import { docKindLabel } from '../../../../shared/work-items/doc-watch-labels'
import { ChevronDown, ChevronRight, Pin, PinOff } from 'lucide-react'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem
} from '@/components/ui/context-menu'
import { WorkBoardCommandStatus } from './WorkBoardCommandStatus'
import { attentionPrs } from './work-board-command-items'
import type { ComponentProps } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { useBoardLabels } from './work-board-labels'
import type { CommandStatus } from './work-board-drop'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'
import { trackProgress, currentWorkStage, workStageLabels } from './work-stage-labels'
import { Badge } from '@/components/ui/badge'

const sectionTint = {
  in_review: '[--hue:70]',
  in_progress: '[--hue:150]',
  todo: '[--hue:295]',
  pinned: '',
  pending: ''
}

type RowProps = {
  item: Item
  prs: WorkPrStatuses
  pinned?: boolean
  onPin: (id: string) => void
  selected: boolean
  select: (id: string) => void
}

export function CommandRowContent({ item, prs }: Pick<RowProps, 'item' | 'prs'>) {
  const t = useTranslate()
  const { presets, statuses } = useBoardLabels()
  const groupName = item.groupName?.trim()
  const status = item.display?.status ?? item.status
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const kinds = [...new Set(workDocUpdates(item, item.docWatch).map((e) => e.kind))]
  const attention = attentionPrs(item, prs)
  const activeStage = currentWorkStage(item)
  const label = item.directDirectory
    ? t('workBoard.direct.label', 'Original directory')
    : status === 'done' || status === 'canceled'
      ? statuses[status]
      : item.autoPilotUntil
        ? t('workBoard.cockpit.autoPilot', 'Auto-pilot')
        : item.workflowPreset === 'standard'
          ? trackProgress(item, t)
          : activeStage
            ? `${workStageLabels(t, item.workflowPreset)[activeStage]} · ${stages.indexOf(activeStage) + 1}/${stages.length}`
            : presets[item.workflowPreset]
  return (
    <span className="grid w-full min-w-0 gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden className="flex w-3 shrink-0 items-center justify-center">
          <WorkBoardCommandStatus item={item} prs={prs} />
        </span>
        <span title={item.title} className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {item.title}
        </span>
        <span className="shrink-0 font-mono text-3xs text-muted-foreground">{item.identifier}</span>
      </span>
      {(attention.length > 0 || kinds.length > 0) && (
        <span className="flex flex-wrap gap-1 pl-4.5">
          {kinds.map((kind) => (
            <Badge key={kind} variant="warning">
              {docKindLabel(kind, t)}
            </Badge>
          ))}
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
      <span className="flex min-w-0 items-center gap-1.5 pl-4.5">
        {groupName && (
          <Badge variant="referenceLabel" title={groupName} className="max-w-24">
            <span className="truncate">{groupName}</span>
          </Badge>
        )}
        <span
          title={item.liveSummary}
          className="min-w-0 flex-1 truncate text-2xs text-muted-foreground"
        >
          {[
            label,
            item.autoPilotUntil &&
              item.workflowPreset === 'standard' &&
              !item.directDirectory &&
              trackProgress(item, t),
            item.liveSummary
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
    </span>
  )
}

export function CommandRow({
  item,
  prs,
  selected,
  select,
  pinned,
  onPin,
  dragProps
}: RowProps & { dragProps?: ComponentProps<'button'> }) {
  const t = useTranslate()
  const label = pinned
    ? t('workBoard.cockpit.unpin', 'Unpin')
    : t('workBoard.cockpit.pin', 'Pin to top')
  const Icon = pinned ? PinOff : Pin
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-current={selected}
          data-command-row={item.id}
          className="group/row flex items-center rounded-md data-[current=true]:bg-accent"
        >
          <Button
            {...dragProps}
            size="menu"
            variant={selected ? 'ghost-on-accent-inset' : 'ghost-inset'}
            data-work-row={item.id}
            data-current={selected}
            aria-current={selected || undefined}
            onClick={() => select(item.id)}
            className={`h-auto min-w-0 flex-1 text-left ${dragProps ? 'touch-none cursor-grab' : ''}`}
          >
            <CommandRowContent item={item} prs={prs} />
          </Button>
          <span className="shrink-0 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-xs"
                  variant="ghost-inset"
                  aria-label={label}
                  onClick={(event) => {
                    event.stopPropagation()
                    onPin(item.id)
                  }}
                >
                  <Icon className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => onPin(item.id)}>
          <Icon />
          {label}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function SortableCommandRow({ status, ...props }: RowProps & { status: CommandStatus | 'pinned' }) {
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
  collapsed = false,
  dragging = false,
  togglePinned,
  label,
  onPin,
  items,
  prs,
  selected,
  select
}: {
  status: CommandStatus | 'pinned'
  collapsed?: boolean
  dragging?: boolean
  togglePinned?: () => void
  onPin: (id: string) => void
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
  const Chevron = collapsed ? ChevronRight : ChevronDown
  const visibleItems = collapsed ? [] : items
  const highlighted = over?.data.current?.target.status === status
  return (
    <section
      ref={setNodeRef}
      data-work-status={status}
      className={`mb-3 ${status === 'pinned' ? 'border-b pb-2' : ''} rounded-md ${highlighted ? 'ring-1 ring-inset ring-ring' : ''}`}
    >
      <h2
        className={`flex items-center gap-2 px-2 py-1 text-2xs font-semibold text-muted-foreground ${sectionTint[status]}`}
      >
        {status === 'pinned' ? (
          <Button
            variant="ghost-inset"
            size="xs"
            className="w-full justify-start"
            aria-expanded={!collapsed}
            onClick={() => {
              if (togglePinned) {
                trackBoardUsage('pins')
                togglePinned()
              }
            }}
          >
            <Chevron aria-hidden className="size-3" />
            <Pin aria-hidden className="size-3" />
            {label} ({items.length})
          </Button>
        ) : (
          <Badge variant={status === 'pending' ? 'secondary' : 'simulator'}>{label}</Badge>
        )}
      </h2>
      <SortableContext items={visibleItems} strategy={verticalListSortingStrategy}>
        {visibleItems.map((item) => (
          <SortableCommandRow
            key={item.id}
            pinned={status === 'pinned'}
            {...{ item, status, select, prs, onPin }}
            selected={item.id === selected}
          />
        ))}
      </SortableContext>
      {(collapsed ? dragging : !items.length) && (
        <div className="mx-1 rounded-md border border-dashed px-2 py-2 text-center text-2xs text-muted-foreground">
          {t('workBoard.cockpit.dropInto', 'Drop into {{status}}', { status: label })}
        </div>
      )}
    </section>
  )
}
