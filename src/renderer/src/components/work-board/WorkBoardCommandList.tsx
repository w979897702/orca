import { useEffect, useEffectEvent, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent
} from '@dnd-kit/core'
import { toast } from 'sonner'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import {
  releaseCalendarDay,
  normalizeVersionKey,
  releaseCountdown
} from '../../../../shared/work-items/release-calendar'
import { type boardVersions, countdownLabel } from './work-board-release-calendar'
import { ChevronRight, ListFilter, PanelLeftClose } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { useBoardLabels } from './work-board-labels'
import { boardRpc, type Item } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'
import { detect } from './WorkBoardDragTargets'
import { resolveCommandListMove, type CommandStatus } from './work-board-drop'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { attentionPrs, CommandSection, CommandRow, CommandRowContent } from './WorkBoardCommandRows'

export function commandNeedsDecision(item: Item, prs: WorkPrStatuses) {
  return needsWorkDecision(item) || attentionPrs(item, prs).length > 0
}

export function useCockpitShortcuts(cockpit: boolean, move: (step: number) => string | undefined) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier =
      getShortcutPlatform() === 'darwin'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (
      !modifier ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented ||
      isEditableTarget(event.target) ||
      document.body.hasAttribute('data-modal-overlay-open') ||
      (event.target instanceof Element &&
        event.target.closest(
          '[role="dialog"], [role="menu"], [role="listbox"], [data-workspace-composer-root]'
        ))
    ) {
      return
    }
    if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') {
      return
    }
    if (move(event.code === 'BracketRight' ? 1 : -1)) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  useEffect(() => {
    if (!cockpit) {
      return
    }
    window.addEventListener('keydown', handleShortcut, true)
    return () => window.removeEventListener('keydown', handleShortcut, true)
  }, [cockpit])
}

const groupOrder = ['in_review', 'in_progress', 'todo', 'pending'] as const

export function groupCommandItems(items: Item[], prs: WorkPrStatuses) {
  const groups: Record<(typeof groupOrder)[number] | 'history', Item[]> = {
    in_review: [],
    in_progress: [],
    todo: [],
    pending: [],
    history: []
  }
  for (const item of items) {
    const status = item.display?.status ?? item.status
    if (status === 'done' || status === 'canceled') {
      groups.history.push(item)
    } else {
      groups[commandNeedsDecision(item, prs) ? 'in_review' : status].push(item)
    }
  }
  groups.in_review.sort((a, b) => Number(!!b.waiting) - Number(!!a.waiting))
  return groups
}

export function filterCommandItems(
  items: Item[],
  query: string,
  version: string | null,
  prs: WorkPrStatuses
) {
  const needle = query.trim().toLowerCase()
  const matching = items.filter((i) =>
    [i.title, i.identifier, i.groupName, i.description, i.liveSummary]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  )
  const groups = groupCommandItems(
    version ? matching.filter((i) => normalizeVersionKey(i.groupName ?? '') === version) : matching,
    prs
  )
  return { needle, matching, groups }
}

export function visibleCommandItems(
  groups: ReturnType<typeof groupCommandItems>,
  decisionsOnly: boolean,
  history: boolean
) {
  if (decisionsOnly) {
    return groups.in_review
  }
  return [...groupOrder.flatMap((key) => groups[key]), ...(history ? groups.history : [])]
}

const commandCollisions: CollisionDetection = (args) => {
  const rect = args.collisionRect
  const pointer = args.pointerCoordinates ?? {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2
  }
  const [hit] = detect({ ...args, pointerCoordinates: pointer })
  if (!hit) {
    return []
  }
  // 滚出列表的行仍有测量坐标，不能接收落在列表标题或筛选栏上的指针。
  if (
    args.pointerCoordinates &&
    !hit.data?.droppableContainer.node.current?.contains(
      document.elementFromPoint(pointer.x, pointer.y)
    )
  ) {
    return []
  }
  const target = args.droppableRects.get(hit.id)
  return target
    ? [{ ...hit, data: { ...hit.data, after: pointer.y > target.top + target.height / 2 } }]
    : []
}

export function WorkBoardCommandList({
  snapshot,
  refresh,
  groups,
  prs,
  decisionsOnly,
  toggleDecisions,
  versions,
  version,
  setVersion,
  history,
  toggleHistory,
  selected,
  select,
  move,
  collapse
}: {
  snapshot: BoardData['snapshot']
  refresh: () => Promise<void>
  groups: ReturnType<typeof groupCommandItems>
  prs: WorkPrStatuses
  decisionsOnly: boolean
  versions: ReturnType<typeof boardVersions>
  version: string | null
  setVersion: (key: string | null) => void
  toggleDecisions: () => void
  history: boolean
  toggleHistory: () => void
  selected?: string
  select: (id: string) => void
  move: (step: number, fromId?: string) => string | undefined
  collapse: () => void
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const today = releaseCalendarDay()
  const activeVersions = versions.filter(
    (row) =>
      row.version === version ||
      row.activeWork ||
      !row.entry?.releaseDate ||
      row.entry.releaseDate >= today
  )
  const decisionLabel = t('workBoard.inbox.title', 'Decision inbox')
  const collapseLabel = t('workBoard.cockpit.collapse', 'Collapse command list')
  const [dragId, setDragId] = useState<string | null>(null)
  const dragged = dragId ? snapshot.items.find((item) => item.id === dragId) : undefined
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] }
    })
  )
  async function finishDrag({ active, over, collisions }: DragEndEvent) {
    setDragId(null)
    const target = over?.data.current?.target
    if (!over || !target) {
      return
    }
    const sectionStatus: CommandStatus = target.status
    const change = resolveCommandListMove(
      snapshot.items,
      groupCommandItems(snapshot.items, prs)[sectionStatus],
      {
        id: String(active.id),
        sectionStatus,
        anchorId: target.kind === 'item' ? String(over.id) : null,
        after: !!collisions?.[0]?.data?.after,
        decisionsOnly
      }
    )
    if (!change) {
      return
    }
    try {
      await boardRpc('move', change)
    } catch (error) {
      toast.error(String(error))
    }
    await refresh()
  }
  return (
    <nav
      aria-label={t('workBoard.cockpit.list', 'Command list')}
      className="flex min-h-0 w-[276px] max-w-[40%] shrink-0 flex-col border-r"
      onKeyDown={(e) => {
        if (
          dragId ||
          e.defaultPrevented ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')
        ) {
          return
        }
        e.preventDefault()
        const row =
          e.target instanceof Element
            ? e.target.closest<HTMLButtonElement>('[data-work-row]')
            : null
        const id = move(e.key === 'ArrowDown' ? 1 : -1, row?.dataset.workRow)
        if (id) {
          e.currentTarget
            .querySelector<HTMLButtonElement>(`[data-work-row="${CSS.escape(id)}"]`)
            ?.focus()
        }
      }}
    >
      <header className="flex h-11 shrink-0 items-center justify-between border-b px-3">
        <Button
          size="pill"
          variant={decisionsOnly ? 'secondary' : 'outline'}
          aria-pressed={decisionsOnly}
          onClick={toggleDecisions}
        >
          <ListFilter /> {decisionLabel} ({groups.in_review.length})
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={collapseLabel} onClick={collapse}>
              <PanelLeftClose />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{collapseLabel}</TooltipContent>
        </Tooltip>
      </header>
      {versions.length > 0 && (
        <div className="scrollbar-sleek flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5">
          <Button
            size="pill"
            variant={!version ? 'secondary' : 'ghost'}
            aria-pressed={!version}
            onClick={() => setVersion(null)}
          >
            {t('workBoard.calendar.all', 'All')}
          </Button>
          {activeVersions.map((row) => {
            const countdown = row.entry && releaseCountdown(row.entry, today)
            return (
              <Button
                key={row.version}
                size="pill"
                variant={version === row.version ? 'secondary' : 'outline'}
                aria-pressed={version === row.version}
                onClick={() => setVersion(version === row.version ? null : row.version)}
                className="shrink-0"
              >
                {countdown?.urgency === 'urgent' && (
                  <span aria-hidden className="size-1.5 rounded-full bg-status-warning-text" />
                )}
                {row.label}
                {countdown && ` · ${countdownLabel(t, countdown)}`}
              </Button>
            )
          })}
        </div>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={commandCollisions}
        onDragStart={({ active }) => setDragId(String(active.id))}
        onDragCancel={() => setDragId(null)}
        onDragEnd={finishDrag}
      >
        <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto p-2">
          {groupOrder.map(
            (key) =>
              (!decisionsOnly || key === 'in_review') &&
              (groups[key].length > 0 || !!dragged) && (
                <CommandSection
                  key={key}
                  status={key}
                  label={key === 'in_review' ? decisionLabel : statuses[key]}
                  items={groups[key]}
                  {...{ prs, selected, select }}
                />
              )
          )}
          {!decisionsOnly && groups.history.length > 0 && (
            <section className="border-t pt-1">
              <Button
                size="xs"
                variant="ghost-inset"
                aria-expanded={history}
                onClick={toggleHistory}
              >
                <ChevronRight className={history ? 'rotate-90' : undefined} />{' '}
                {t('workBoard.native.history', 'History')} ({groups.history.length})
              </Button>
              {history &&
                groups.history.map((item) => (
                  <CommandRow
                    key={item.id}
                    {...{ item, prs, select }}
                    selected={item.id === selected}
                  />
                ))}
            </section>
          )}
        </div>
        {createPortal(
          <DragOverlay dropAnimation={null} className="pointer-events-none">
            {dragged && (
              <div
                inert
                data-work-drag-overlay="item"
                className="cursor-grabbing rounded-md border bg-popover px-2 py-1 text-popover-foreground shadow-floating"
              >
                <CommandRowContent item={dragged} prs={prs} />
              </div>
            )}
          </DragOverlay>,
          document.body
        )}
      </DndContext>
    </nav>
  )
}
