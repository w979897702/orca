import { pinnedShortcut } from './use-cockpit-shortcuts'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { WorkRowActions } from './WorkRowActions'
import { useReleaseEnabled, useWorkVersionLabel } from './work-board-release-calendar'
import { trackBoardUsage, type Item } from './work-board-rpc'
import { workDocUpdates } from '../../../../shared/work-items/doc-watch'
import {
  docSources,
  docReasons,
  docUpdateLabel
} from '../../../../shared/work-items/doc-watch-labels'
import { ChevronDown, ChevronRight, FileDiff, Pin, PinOff } from 'lucide-react'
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
import {
  SortableContext,
  useSortable,
  rectSortingStrategy,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { trackProgress, currentWorkStage, workStageIds, workStageLabels } from './work-stage-labels'

type RowProps = {
  item: Item
  prs: WorkPrStatuses
  pinnedIndex?: number
  onPin: (id: string) => void
  selected: boolean
  select: (id: string) => void
}

export function DocumentInboxButton({ count, open }: { count: number; open: () => void }) {
  const t = useTranslate()
  const releaseEnabled = useReleaseEnabled()
  const all = releaseEnabled
    ? t('workBoard.schedule.allVersions', 'All versions')
    : t('workBoard.native.taskCenter', 'Task Center')
  return (
    <div data-work-docs="">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="xs" variant="ghost" onClick={open} aria-description={all}>
            <FileDiff />
            {t('workBoard.docWatch.entry', 'Document updates {{total}}', { total: count })}
            <ChevronRight className="ml-auto" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{all}</TooltipContent>
      </Tooltip>
    </div>
  )
}

function DocumentTag({ item }: { item: Item }) {
  const t = useTranslate()
  const updates = workDocUpdates(item, item.docWatch)
  if (!updates.length) {
    return null
  }
  const reasons = docReasons(updates, t).join(' · ')
  return (
    <span data-work-tag="docs" title={reasons}>
      <FileDiff aria-hidden size={12} />
      <span aria-hidden>{docSources(updates)}</span>
      <span className="sr-only">{docUpdateLabel(updates, t)}</span>
    </span>
  )
}

export function PinnedContent({ item, prs }: Pick<RowProps, 'item' | 'prs'>) {
  return (
    <>
      <span className="flex w-3 shrink-0 justify-center empty:hidden">
        <WorkBoardCommandStatus item={item} prs={prs} />
      </span>
      <span data-work-tile-content="" className="grid min-w-0 flex-1 justify-items-start gap-0.5">
        <span data-work-tile-title="" className="min-w-0 line-clamp-2 break-all whitespace-normal">
          {item.title}
        </span>
        <DocumentTag item={item} />
      </span>
    </>
  )
}

export function CommandRowContent({ item, prs }: Pick<RowProps, 'item' | 'prs'>) {
  const t = useTranslate()
  const { presets, statuses } = useBoardLabels()
  const groupName = useWorkVersionLabel(item.groupName)
  const status = item.display?.status ?? item.status
  const stages = workStageIds(item)
  const attention = attentionPrs(item, prs)
  const activeStage = stages.length ? currentWorkStage(item) : undefined
  const label = item.directDirectory
    ? t('workBoard.direct.label', 'Original directory')
    : status === 'done' || status === 'canceled'
      ? statuses[status]
      : item.autoPilotUntil
        ? t('workBoard.cockpit.autoPilot', 'Auto-pilot')
        : item.workflowPreset !== 'quick_fix'
          ? trackProgress(item, t)
          : activeStage
            ? `${workStageLabels(t, item.workflowPreset)[activeStage]} · ${stages.indexOf(activeStage) + 1}/${stages.length}`
            : presets[item.workflowPreset]
  const subtitle =
    item.autoPilotUntil && item.workflowPreset === 'standard' && !item.directDirectory
      ? `${label} · ${trackProgress(item, t)}`
      : label
  const details = [!item.directDirectory && groupName, subtitle].filter(Boolean).join(' · ')
  const failed = attention.some((pr) => pr.ciState === 'failing')
  const changes = attention.some((pr) => pr.reviewState === 'changes_requested')
  const alerts = failed || changes
  return (
    <span data-work-line="" className="grid w-full min-w-0 gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="flex w-3 shrink-0 items-center justify-center empty:hidden">
          <WorkBoardCommandStatus item={item} prs={prs} />
        </span>
        <span
          title={item.title}
          className="min-w-0 flex-1 truncate text-[13px] leading-5 font-medium"
        >
          {item.title}
        </span>
        <span className="min-w-6 shrink-0 text-right font-mono text-2xs text-muted-foreground group-hover/row:opacity-0 group-focus-within/row:opacity-0">
          {item.identifier}
        </span>
      </span>
      <span data-work-meta="" title={details}>
        <DocumentTag item={item} />
        <span className="min-w-0 grow basis-8 truncate tabular-nums">
          {alerts && !item.directDirectory ? groupName : details}
        </span>
        {alerts && (
          <span className="flex max-w-full flex-wrap items-center gap-1">
            {failed && (
              <span data-work-tag="ci">{t('workBoard.sentinel.ciFailed', 'CI failed')}</span>
            )}
            {changes && (
              <span
                data-work-tag="review"
                title={t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
              >
                {t('workFirst.needsChanges', 'Changes')}
              </span>
            )}
          </span>
        )}
      </span>
    </span>
  )
}

export function CommandRow({
  item,
  prs,
  selected,
  select,
  pinnedIndex,
  onPin,
  dragProps
}: RowProps & { dragProps?: ComponentProps<'button'> }) {
  const t = useTranslate()
  const pinned = pinnedIndex !== undefined
  const shortcut = pinned ? pinnedShortcut(pinnedIndex) : undefined
  const label = pinned
    ? t('workBoard.cockpit.unpin', 'Unpin')
    : t('workBoard.cockpit.pin', 'Pin to top')
  const Icon = pinned ? PinOff : Pin
  const row = (
    <Button
      {...dragProps}
      size="menu"
      variant={selected ? 'ghost-on-accent-inset' : 'ghost-inset'}
      data-work-row={item.id}
      data-current={selected}
      aria-current={selected || undefined}
      onClick={() => select(item.id)}
      className={`relative min-w-0 flex-1 text-left ${pinned ? 'justify-start' : 'h-auto'} ${dragProps ? 'touch-none cursor-grab' : ''}`}
    >
      {pinned ? (
        <PinnedContent item={item} prs={prs} />
      ) : (
        <CommandRowContent item={item} prs={prs} />
      )}
    </Button>
  )
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-current={selected}
          data-command-row={item.id}
          data-work-tile={pinned || undefined}
          className="group/row relative flex h-full min-w-0 items-center"
        >
          {pinned ? (
            <Tooltip>
              <TooltipTrigger asChild>{row}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={4} className="max-w-sm">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 break-words">
                    {[item.title, ...docReasons(workDocUpdates(item, item.docWatch), t)].join(
                      ' · '
                    )}
                  </span>
                  {shortcut && (
                    <ShortcutKeyCombo size="compact" keys={shortcut} className="shrink-0" />
                  )}
                </span>
              </TooltipContent>
            </Tooltip>
          ) : (
            <>
              {row}
              <span className="pointer-events-none absolute top-1 right-1 opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:opacity-100">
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
            </>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => onPin(item.id)}>
          <Icon />
          {label}
        </ContextMenuItem>
        <WorkRowActions item={item} prs={prs} />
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
  const heading = (
    <span className="flex w-full min-w-0 items-center gap-1.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
      {status === 'pinned' ? <Chevron aria-hidden className="size-3" /> : <span className="w-3" />}
      <span className="truncate">{label}</span>
      <span className="ml-auto font-normal tabular-nums">{items.length}</span>
    </span>
  )
  return (
    <section
      ref={setNodeRef}
      data-work-status={status}
      className={highlighted ? 'mb-3 rounded-md ring-1 ring-inset ring-ring' : 'mb-3 rounded-md'}
    >
      <h2 className="mb-1">
        {status === 'pinned' ? (
          <Button
            variant="ghost-inset"
            size="xs"
            className="w-full"
            aria-expanded={!collapsed}
            onClick={() => {
              if (togglePinned) {
                trackBoardUsage('pins')
                togglePinned()
              }
            }}
          >
            {heading}
          </Button>
        ) : (
          <span className="flex h-6 items-center px-2">{heading}</span>
        )}
      </h2>
      <SortableContext
        items={visibleItems}
        strategy={status === 'pinned' ? rectSortingStrategy : verticalListSortingStrategy}
      >
        <div
          data-work-tray={status === 'pinned' || undefined}
          className={
            status === 'pinned' && visibleItems.length
              ? 'grid grid-cols-2 gap-[7px] px-0.5 pt-0.5 pb-1'
              : undefined
          }
        >
          {visibleItems.map((item, index) => (
            <SortableCommandRow
              key={item.id}
              pinnedIndex={status === 'pinned' ? index : undefined}
              {...{ item, status, select, prs, onPin }}
              selected={item.id === selected}
            />
          ))}
        </div>
      </SortableContext>
      {(collapsed ? dragging : !items.length) && (
        <div className="mx-1 rounded-md border border-dashed px-2 py-2 text-center text-2xs text-muted-foreground">
          {t('workBoard.cockpit.dropInto', 'Drop into {{status}}', { status: label })}
        </div>
      )}
    </section>
  )
}
