import {
  reviewWindowLabel,
  reviewWindows,
  type ReviewWindow
} from '../../../../shared/work-items/data-review'
import { trackBoardUsage, withBoardUsage, boardRpc, type Item } from './work-board-rpc'
import { useLayoutEffect, useRef, useState } from 'react'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { WorkScrollArea } from '@/work-first/WorkScrollArea'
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
import {
  releaseCalendarDay,
  releaseCountdown
} from '../../../../shared/work-items/release-calendar'
import { useReleaseEnabled, countdownLabel } from './work-board-release-calendar'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'
import { ChevronRight, ListFilter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InboxButton } from '@/work-first/WorkInbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { groupOrder, groupCommandItems, type filterCommandItems } from './work-board-command-items'
import { useBoardLabels } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import { detect } from './WorkBoardDragTargets'
import { resolveCommandListMove, type CommandStatus } from './work-board-drop'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { Action, boardSelectPosition } from './work-board-actions'
import { Cleanup } from './WorkBoardCleanup'
import {
  DocumentInboxButton,
  CommandSection,
  CommandRow,
  CommandRowContent,
  PinnedContent
} from './WorkBoardCommandRows'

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
  if (!target) {
    return []
  }
  const after =
    hit.data?.droppableContainer.data.current?.target.status === 'pinned'
      ? pointer.x > target.left + target.width / 2
      : pointer.y > target.top + target.height / 2
  return [{ ...hit, data: { ...hit.data, after } }]
}

export function WorkBoardCommandList({
  snapshot,
  refresh,
  groups,
  documents,
  decisionCount,
  waitingList,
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
  runDataReview,
  runFactAudit,
  runPreReviewRegression,
  openReadiness,
  history,
  more,
  toggleHistory,
  selected,
  select,
  move,
  actions
}: {
  snapshot: BoardData['snapshot']
  refresh: () => Promise<void>
  groups: ReturnType<typeof filterCommandItems>['groups']
  waitingList: React.ReactNode
  documents: { count: number; open: () => void }
  decisionCount: number
  pinnedCollapsed: boolean
  togglePinned: () => void
  placePin: (id: string, anchor: string | null, after: boolean) => void
  removePin: (id: string) => void
  prs: WorkPrStatuses
  decisionsOnly: boolean
  versions: BoardVersion<Item>[]
  version: string | null
  runDataReview: (version: string, window: ReviewWindow) => Promise<void>
  runFactAudit: (version: string) => Promise<void>
  runPreReviewRegression: (version: string) => Promise<void>
  openReadiness: (version: string) => void
  setVersion: (key: string | null) => void
  toggleDecisions: () => void
  history: boolean
  more: () => void
  toggleHistory: () => void
  selected?: string
  select: (id: string) => void
  move: (step: number, fromId?: string) => string | undefined
  actions: React.ReactNode
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const releaseEnabled = useReleaseEnabled()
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
  const historyRows = history && !decisionsOnly ? groups.history.filter((i) => !i.summaryOnly) : []
  const listRef = useRef<HTMLElement>(null)
  const previousHistoryId = useRef<string | undefined>(undefined)
  const historyId = historyRows.some((row) => row.id === selected) ? selected : undefined
  useLayoutEffect(() => {
    if (selected && previousHistoryId.current === selected && !historyId) {
      listRef.current
        ?.querySelector('[data-work-row][aria-current="true"]')
        ?.scrollIntoView({ block: 'nearest', behavior: motionSafeScrollBehavior() })
    }
    previousHistoryId.current = historyId
  }, [selected, historyId])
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
      ref={listRef}
      aria-label={t('workBoard.cockpit.list', 'Command list')}
      className="flex min-h-0 flex-1 flex-col"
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
      <header data-work-filter="" className="flex shrink-0 items-center gap-0.5">
        {releaseEnabled && (
          <Select
            value={version ?? '*'}
            onValueChange={(v) => {
              trackBoardUsage('version')
              setVersion(v === '*' ? null : v)
            }}
          >
            <SelectTrigger
              size="xs"
              className="min-w-0 flex-1"
              aria-label={t('workBoard.calendar.all', 'All')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent {...boardSelectPosition}>
              <SelectItem value="*">{t('workBoard.calendar.all', 'All')}</SelectItem>
              {activeVersions.map((row) => (
                <SelectItem key={row.version} value={row.version}>
                  {row.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <InboxButton
          pressed={decisionsOnly}
          label={decisionLabel}
          onClick={withBoardUsage('decisions', toggleDecisions)}
        >
          <ListFilter />
          {decisionCount || null}
        </InboxButton>
        {actions}
      </header>
      {documents.count > 0 && <DocumentInboxButton {...documents} />}
      {releaseEnabled && selectedVersion && (
        <div className="flex flex-wrap items-center gap-1 px-2 py-1.5">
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
          {reviewWindows.map((window) => (
            <Action
              key={window}
              size="xs"
              variant="ghost"
              run={() => runDataReview(selectedVersion.label, window)}
            >
              {reviewWindowLabel(window)}
            </Action>
          ))}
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
        <WorkScrollArea surface="inbox">
          {waitingList}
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
            <section>
              <div className="flex items-center justify-between gap-1">
                <Button
                  size="xs"
                  variant="ghost-inset"
                  aria-expanded={history}
                  onClick={withBoardUsage('history', toggleHistory)}
                >
                  <span className="flex items-center gap-1.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
                    <ChevronRight className={history ? 'size-3 rotate-90' : 'size-3'} />
                    {t('workBoard.native.history', 'History')}{' '}
                    <span className="font-normal tabular-nums">{groups.history.length}</span>
                  </span>
                </Button>
                <Cleanup compact refresh={refresh} />
              </div>
              {historyRows.map((item) => (
                <CommandRow
                  key={item.id}
                  onPin={(id) => placePin(id, null, false)}
                  {...{ item, prs, select }}
                  selected={item.id === selected}
                />
              ))}
              {historyRows.length > 0 && historyRows.length < groups.history.length && (
                <Button size="xs" variant="ghost-inset" onClick={more}>
                  {t('gitGraph.loadMore', 'Load more')}
                </Button>
              )}
            </section>
          )}
        </WorkScrollArea>
        {createPortal(
          <DragOverlay dropAnimation={null} className="pointer-events-none">
            {dragged && (
              <div
                inert
                data-work-drag-overlay="item"
                className="cursor-grabbing rounded-md border bg-popover px-2 py-1 text-popover-foreground shadow-floating"
              >
                {groups.pinned.includes(dragged) ? (
                  <span className="flex min-w-0 items-center gap-1.5">
                    <PinnedContent item={dragged} prs={prs} />
                  </span>
                ) : (
                  <CommandRowContent item={dragged} prs={prs} />
                )}
              </div>
            )}
          </DragOverlay>,
          document.body
        )}
      </DndContext>
    </nav>
  )
}
