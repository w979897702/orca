import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  pointerWithin,
  closestCenter,
  type CollisionDetection
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronRight, GripVertical, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useBoardLabels, statusColors } from './work-board-labels'
import type { BoardData } from './WorkBoardPage'
import { boardRpc, type Item } from './work-board-rpc'
import { WorkBoardCard } from './WorkBoardCard'
import { Cleanup } from './WorkBoardCleanup'
import { resolveWorkItemMove, type DragData } from './work-board-drop'

const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 }
const columns = ['todo', 'in_progress', 'in_review', 'pending'] as const
const groupId = (status: string, name: string | null) => JSON.stringify([status, name])
function Sortable({
  id,
  data,
  disabled,
  children
}: {
  id: string
  data: DragData
  disabled?: boolean
  children: (handle: ReactNode) => ReactNode
}) {
  const drag = useSortable({ id, data: { target: data }, disabled })
  return (
    <div
      ref={drag.setNodeRef}
      className={drag.isOver && !drag.isDragging ? 'rounded-xl ring-1 ring-ring' : 'min-w-0'}
      style={{
        transform: drag.isDragging ? undefined : CSS.Transform.toString(drag.transform),
        transition: drag.isDragging ? undefined : drag.transition,
        opacity: drag.isDragging ? 0.4 : undefined
      }}
    >
      {children(
        <button
          type="button"
          className="touch-none cursor-grab text-muted-foreground"
          ref={drag.setActivatorNodeRef}
          {...drag.attributes}
          {...drag.listeners}
          aria-label={data.label}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical className="size-3.5" />
        </button>
      )}
    </div>
  )
}
function Column({ status, children }: { status: Item['status']; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({
    id: status,
    data: { target: { kind: 'column', status, groupName: null, label: status } satisfies DragData }
  })
  return (
    <section
      ref={setNodeRef}
      data-work-status={status}
      className={`flex h-full min-h-0 min-w-0 flex-col rounded-xl bg-muted/40 p-2.5 ${
        isOver ? 'ring-1 ring-inset ring-ring' : ''
      }`}
    >
      {children}
    </section>
  )
}
const detect: CollisionDetection = (args) => {
  const source = args.active.data.current?.target
  const candidates = args.droppableContainers.filter(
    (c) =>
      source?.kind !== 'group' ||
      (c.data.current?.target.kind === 'group' && c.data.current.target.status === source.status)
  )
  const hits = (args.pointerCoordinates ? pointerWithin : closestCenter)({
    ...args,
    droppableContainers: candidates
  })
  const rank = (id: string | number) =>
    ['item', 'group', 'column'].indexOf(
      args.droppableContainers.find((c) => c.id === id)?.data.current?.target.kind
    )
  return hits.sort((a, b) => rank(a.id) - rank(b.id))
}
export function WorkBoardKanban({
  data,
  open,
  query,
  refresh,
  create
}: {
  data: BoardData
  open: (id: string) => void
  query: string
  refresh: () => Promise<void>
  create: (group: string | null, status: Item['status']) => void
}) {
  const t = useTranslate(),
    { statuses } = useBoardLabels()
  const [history, setHistory] = useState(false)
  const [activeDrag, setActiveDrag] = useState<DragData | null>(null)
  const activeItem =
    activeDrag?.kind === 'item'
      ? data.snapshot.items.find((item) => item.id === activeDrag.itemId)
      : undefined
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor)
  )
  const [closed, setClosed] = useState<string[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem('workBoard.collapsedGroups') ?? '[]')
      return Array.isArray(value) ? value.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const [searchClosed, setSearchClosed] = useState<string[]>([])
  const visible = data.snapshot.items.filter((i) =>
    [i.title, i.identifier, i.groupName, i.description]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase())
  )
  const rows = (status: Item['status']) =>
    visible.filter((i) => (i.display?.status ?? i.status) === status)
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detect}
      onDragStart={({ active }) => setActiveDrag(active.data.current?.target ?? null)}
      onDragCancel={() => setActiveDrag(null)}
      onDragEnd={async ({ active, over }) => {
        setActiveDrag(null)
        if (!over || active.id === over.id) {
          return
        }
        const rect = active.rect.current.translated
        const move = resolveWorkItemMove(
          data.snapshot,
          active.data.current?.target,
          over.data.current?.target,
          !!rect && rect.top + rect.height / 2 > over.rect.top + over.rect.height / 2
        )
        if (!move) {
          return
        }
        try {
          await (move.kind === 'item'
            ? boardRpc('move', {
                id: move.item.id,
                ifVersion: move.item.version,
                targetStatus: move.targetStatus,
                targetGroupName: move.targetGroupName,
                beforeItemId: move.beforeItemId
              })
            : boardRpc('group.move', {
                status: move.status,
                groupName: move.groupName,
                beforeGroupName: move.beforeGroupName,
                ifVersion: move.ifVersion
              }))
        } catch (e) {
          toast.error(String(e))
        } finally {
          await refresh()
        }
      }}
    >
      <div className="min-h-0 flex-1">
        <div className="grid h-full min-w-0 grid-cols-4 gap-3">
          {columns.map((status) => {
            const items = rows(status),
              groups = [
                ...new Set([
                  ...data.snapshot.groupOrders[status].names,
                  ...items.map((i) => i.groupName)
                ])
              ].filter((g) => items.some((i) => i.groupName === g))
            return (
              <Column key={status} status={status}>
                <header className="mb-2 flex items-center gap-2">
                  <span className={`size-[7px] shrink-0 rounded-full ${statusColors[status]}`} />
                  <h3 className="text-sm font-semibold">{statuses[status]}</h3>
                  <Badge variant="boardCount" className="ml-auto">
                    {items.length}
                  </Badge>
                </header>
                <div className="scrollbar-sleek -mx-2 grid min-h-0 flex-1 content-start gap-2 overflow-y-auto overscroll-contain p-2">
                  <SortableContext
                    items={groups.map((g) => groupId(status, g))}
                    strategy={verticalListSortingStrategy}
                  >
                    {groups.map((groupName) => {
                      const id = groupId(status, groupName),
                        entries = items
                          .filter((i) => i.groupName === groupName)
                          .sort(
                            (left, right) =>
                              priorityRank[left.priority] - priorityRank[right.priority]
                          ),
                        label = groupName ?? t('workBoard.native.ungrouped', 'Ungrouped'),
                        collapsed = query
                          ? searchClosed.includes(JSON.stringify([id, query]))
                          : closed.includes(id)
                      return (
                        <Sortable
                          key={id}
                          id={id}
                          data={{ kind: 'group', status, groupName, label }}
                        >
                          {(handle) => (
                            <>
                              <div className="group mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                                {handle}
                                <button
                                  className="flex min-w-0 flex-1 items-center gap-1 text-left"
                                  aria-expanded={!collapsed}
                                  onClick={() => {
                                    const key = query ? JSON.stringify([id, query]) : id
                                    const previous = query ? searchClosed : closed
                                    const next = collapsed
                                      ? previous.filter((k) => k !== key)
                                      : [...previous, key]
                                    if (query) {
                                      setSearchClosed(next)
                                    } else {
                                      setClosed(next)
                                      localStorage.setItem(
                                        'workBoard.collapsedGroups',
                                        JSON.stringify(next)
                                      )
                                    }
                                  }}
                                >
                                  <ChevronRight
                                    className={`size-3 ${collapsed ? '' : 'rotate-90'}`}
                                  />
                                  <span className="min-w-0 truncate">{label}</span>{' '}
                                  <span className="ml-auto">{entries.length}</span>
                                </button>
                                <button
                                  aria-label={t('workBoard.native.newWork', 'New Work')}
                                  onClick={() => create(groupName, status)}
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                                >
                                  <Plus className="size-4" />
                                </button>
                              </div>
                              {!collapsed && (
                                <SortableContext
                                  items={entries.map((i) => i.id)}
                                  strategy={verticalListSortingStrategy}
                                >
                                  <div className="grid gap-2">
                                    {entries.map((item) => (
                                      <Sortable
                                        key={item.id}
                                        id={item.id}
                                        disabled={status !== item.status}
                                        data={{
                                          kind: 'item',
                                          status,
                                          groupName,
                                          itemId: item.id,
                                          label: item.title
                                        }}
                                      >
                                        {(grip) => (
                                          <WorkBoardCard
                                            {...{ data, item, refresh, open }}
                                            handle={grip}
                                          />
                                        )}
                                      </Sortable>
                                    ))}
                                  </div>
                                </SortableContext>
                              )}
                            </>
                          )}
                        </Sortable>
                      )
                    })}
                  </SortableContext>
                  {!items.length && (
                    <div className="grid min-h-24 place-content-center rounded-xl border border-dashed text-center text-2xs text-muted-foreground">
                      {t('workBoard.native.emptyColumn', 'No {{status}} items. Drop work here.', {
                        status: statuses[status]
                      })}
                    </div>
                  )}
                </div>
                {status === 'todo' && (
                  <Button
                    size="sm"
                    variant="dashed"
                    className="mt-2"
                    onClick={() => create(null, status)}
                  >
                    <Plus />
                    {t('workBoard.native.addWork', 'Add Work Item')}
                  </Button>
                )}
              </Column>
            )
          })}
        </div>
      </div>
      <section className="mt-3 shrink-0 rounded-xl border bg-card px-3">
        <header className="flex items-center gap-2 py-2">
          <button
            aria-expanded={history}
            className="flex flex-1 items-center gap-2 text-sm font-semibold"
            onClick={() => setHistory(!history)}
          >
            <ChevronRight className={`size-4 ${history ? 'rotate-90' : ''}`} />
            {t('workBoard.native.history', 'History')}
            <span className="text-xs font-normal text-muted-foreground">
              {t('workBoard.native.historyHint', 'Completed and canceled')}
            </span>
            <Badge variant="boardCount">{rows('done').length + rows('canceled').length}</Badge>
          </button>
          <Cleanup refresh={refresh} />
        </header>
        {history && (
          <div className="scrollbar-sleek grid max-h-[40dvh] grid-cols-2 gap-3 overflow-y-auto border-t py-3">
            {(['done', 'canceled'] as const).map((s) => (
              <section key={s} className="grid content-start gap-2">
                <h3 className="flex items-center gap-2 text-xs font-semibold">
                  <span
                    className={`size-2 rounded-full ${s === 'done' ? 'bg-callout-note' : 'bg-muted-foreground'}`}
                  />
                  {statuses[s]} {rows(s).length}
                </h3>
                {rows(s).map((item) => (
                  <WorkBoardCard key={item.id} {...{ data, item, open, refresh }} />
                ))}
              </section>
            ))}
          </div>
        )}
      </section>
      {createPortal(
        <DragOverlay dropAnimation={null} className="pointer-events-none">
          {activeDrag && (
            <div
              inert
              data-work-drag-overlay={activeDrag.kind}
              className="pointer-events-none cursor-grabbing rounded-xl shadow-lg ring-1 ring-ring/30"
            >
              {activeItem && (
                <WorkBoardCard
                  item={activeItem}
                  {...{ data, open, refresh }}
                  handle={<GripVertical className="size-3.5 text-muted-foreground" />}
                />
              )}
              {activeDrag.kind === 'group' && (
                <div className="flex items-center gap-1 rounded-xl bg-card px-2 py-1 text-xs text-muted-foreground">
                  <GripVertical className="size-3.5 shrink-0" />
                  <span className="truncate">{activeDrag.label}</span>
                </div>
              )}
            </div>
          )}
        </DragOverlay>,
        document.body
      )}
    </DndContext>
  )
}
