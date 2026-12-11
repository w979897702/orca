import { trackBoardUsage, withBoardUsage, boardRpc } from './work-board-rpc'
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
  releaseCountdown
} from '../../../../shared/work-items/release-calendar'
import { type boardVersions, countdownLabel } from './work-board-release-calendar'
import { ChevronRight, ListFilter, PanelLeftClose } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { groupOrder, groupCommandItems, type filterCommandItems } from './work-board-command-items'
import { useBoardLabels } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import { detect } from './WorkBoardDragTargets'
import { resolveCommandListMove, type CommandStatus } from './work-board-drop'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { Action } from './work-board-actions'
import { Cleanup } from './WorkBoardCleanup'
import { CommandSection, CommandRow, CommandRowContent } from './WorkBoardCommandRows'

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
      trackBoardUsage('switchWork', 'hotkey')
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
  decisionCount,
  pinnedCollapsed,
  togglePinned,
  placePin,
  removePin,
  prs,
  decisionsOnly,
  toggleDecisions,
  versions,
  version,
  setVersion,
  runFactAudit,
  runPreReviewRegression,
  openReadiness,
  history,
  toggleHistory,
  selected,
  select,
  move,
  collapse
}: {
  snapshot: BoardData['snapshot']
  refresh: () => Promise<void>
  groups: ReturnType<typeof filterCommandItems>['groups']
  decisionCount: number
  pinnedCollapsed: boolean
  togglePinned: () => void
  placePin: (id: string, anchor: string | null, after: boolean) => void
  removePin: (id: string) => void
  prs: WorkPrStatuses
  decisionsOnly: boolean
  versions: ReturnType<typeof boardVersions>
  version: string | null
  runFactAudit: (version: string) => Promise<void>
  runPreReviewRegression: (version: string) => Promise<void>
  openReadiness: (version: string) => void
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
  const selectedVersion = versions.find((row) => row.version === version)
  const countdown = selectedVersion?.entry && releaseCountdown(selectedVersion.entry, today)
  const versionContext = [
    selectedVersion?.entry?.label ?? selectedVersion?.label,
    countdown && countdownLabel(t, countdown)
  ]
    .filter(Boolean)
    .join(' · ')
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
    const id = String(active.id)
    const anchor = target.kind === 'item' ? String(over.id) : null
    const after = !!collisions?.[0]?.data?.after
    if (target.status === 'pinned') {
      placePin(id, anchor, after)
      return
    }
    const wasPinned = active.data.current?.target.status === 'pinned'
    const sectionStatus: CommandStatus = target.status
    const change = resolveCommandListMove(
      snapshot.items,
      groupCommandItems(snapshot.items, prs)[sectionStatus],
      {
        id,
        sectionStatus,
        anchorId: anchor,
        after,
        decisionsOnly
      }
    )
    if (!change) {
      if (wasPinned) {
        removePin(id)
      }
      return
    }
    try {
      await boardRpc('move', change)
      if (wasPinned) {
        removePin(id)
      }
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
          e.target instanceof Element ? e.target.closest<HTMLElement>('[data-command-row]') : null
        const id = move(e.key === 'ArrowDown' ? 1 : -1, row?.dataset.commandRow)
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
          onClick={withBoardUsage('decisions', toggleDecisions)}
        >
          <ListFilter /> {decisionLabel} ({decisionCount})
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
            onClick={() => {
              trackBoardUsage('version')
              setVersion(null)
            }}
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
                onClick={() => {
                  trackBoardUsage('version')
                  setVersion(version === row.version ? null : row.version)
                }}
                className="shrink-0"
              >
                {countdown?.urgency === 'urgent' && (
                  <span aria-hidden className="size-1.5 rounded-full bg-status-warning-text" />
                )}
                {row.label}
                {version !== row.version && countdown && ` · ${countdownLabel(t, countdown)}`}
              </Button>
            )
          })}
        </div>
      )}
      {selectedVersion && (
        <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 px-2.5 py-1.5">
          <span className="w-full truncate text-xs" title={versionContext}>
            {versionContext}
          </span>
          <Action size="xs" variant="ghost" run={() => runFactAudit(selectedVersion.label)}>
            {t('workBoard.calendar.fact', 'FACT audit')}
          </Action>
          <Action
            size="xs"
            variant="ghost"
            run={() => runPreReviewRegression(selectedVersion.label)}
          >
            {t('workBoard.calendar.preReviewRegression', 'Pre-submission regression')}
          </Action>
          <Button
            size="xs"
            variant="outline"
            onClick={() => openReadiness(selectedVersion.version)}
          >
            {t('workBoard.calendar.readiness', 'Readiness')}
          </Button>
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
          {(groups.pinned.length > 0 || dragged) && (
            <CommandSection
              status="pinned"
              label={t('workBoard.cockpit.pinned', 'Pinned')}
              collapsed={pinnedCollapsed}
              togglePinned={togglePinned}
              dragging={dragId !== null}
              items={groups.pinned}
              onPin={removePin}
              {...{ prs, selected, select }}
            />
          )}
          {groupOrder.map(
            (key) =>
              (!decisionsOnly || key === 'in_review') &&
              (groups[key].length > 0 || !!dragged) && (
                <CommandSection
                  key={key}
                  status={key}
                  label={key === 'in_review' ? decisionLabel : statuses[key]}
                  onPin={(id) => placePin(id, null, false)}
                  items={groups[key]}
                  {...{ prs, selected, select }}
                />
              )
          )}
          {!decisionsOnly && groups.history.length > 0 && (
            <section className="border-t pt-1">
              <div className="flex items-center justify-between gap-1">
                <Button
                  size="xs"
                  variant="ghost-inset"
                  aria-expanded={history}
                  onClick={withBoardUsage('history', toggleHistory)}
                >
                  <ChevronRight className={history ? 'rotate-90' : undefined} />{' '}
                  {t('workBoard.native.history', 'History')} ({groups.history.length})
                </Button>
                <Cleanup compact refresh={refresh} />
              </div>
              {history &&
                groups.history.map((item) => (
                  <CommandRow
                    key={item.id}
                    onPin={(id) => placePin(id, null, false)}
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
