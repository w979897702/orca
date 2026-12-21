import type { ReactNode } from 'react'
import {
  useDroppable,
  pointerWithin,
  closestCenter,
  type DragEndEvent,
  type CollisionDetection
} from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import { toast } from 'sonner'
import { boardRpc, type Item } from './work-board-rpc'
import { resolveWorkItemMove, type DragData } from './work-board-drop'
import type { BoardData } from './WorkBoardPage'
import { withBoardActionCleanup } from './work-board-actions'

export function Sortable({
  id,
  data,
  children
}: {
  id: string
  data: DragData
  children: (handle: ReactNode) => ReactNode
}) {
  const {
    setNodeRef,
    isOver,
    isDragging,
    transform,
    transition,
    setActivatorNodeRef,
    attributes,
    listeners
  } = useSortable({ id, data: { target: data } })
  return (
    <div
      ref={setNodeRef}
      className={isOver && !isDragging ? 'rounded-xl ring-1 ring-ring' : 'min-w-0'}
      style={{
        transform: isDragging ? undefined : CSS.Transform.toString(transform),
        transition: isDragging ? undefined : transition,
        opacity: isDragging ? 0.4 : undefined
      }}
    >
      {children(
        <button
          type="button"
          className="touch-none cursor-grab text-muted-foreground"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={data.label}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical className="size-3.5" />
        </button>
      )}
    </div>
  )
}
export function Column({ status, children }: { status: Item['status']; children: ReactNode }) {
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
export const detect: CollisionDetection = (args) => {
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

export async function finishWorkBoardDrag(
  { active, over }: DragEndEvent,
  snapshot: BoardData['snapshot'],
  refresh: () => Promise<void>,
  releaseEnabled = true
) {
  if (!over || active.id === over.id) {
    return
  }
  const rect = active.rect.current.translated
  // 平铺排序使用同一个虚拟分组，写回时省略分组字段以保留原版本。
  const move = resolveWorkItemMove(
    releaseEnabled
      ? snapshot
      : { ...snapshot, items: snapshot.items.map((item) => ({ ...item, groupName: null })) },
    active.data.current?.target,
    over.data.current?.target,
    !!rect && rect.top + rect.height / 2 > over.rect.top + over.rect.height / 2
  )
  if (!move) {
    return
  }
  await withBoardActionCleanup(
    async () => {
      try {
        await (move.kind === 'item'
          ? boardRpc('move', {
              id: move.item.id,
              ifVersion: move.item.version,
              targetStatus: move.targetStatus,
              ...(releaseEnabled ? { targetGroupName: move.targetGroupName } : {}),
              beforeItemId: move.beforeItemId
            })
          : boardRpc('group.move', {
              status: move.status,
              groupName: move.groupName,
              beforeGroupName: move.beforeGroupName,
              projectedGroupNames: move.projectedGroupNames,
              ifVersion: move.ifVersion
            }))
      } catch (e) {
        toast.error(String(e))
      }
    },
    async () => {
      await refresh()
    }
  )
}
