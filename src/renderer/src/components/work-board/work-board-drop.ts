import type { Item } from './work-board-rpc'
import type { BoardData } from './WorkBoardPage'
export type ItemMove = {
  kind: 'item'
  item: Item
  targetStatus: Item['status']
  targetGroupName: string | null
  beforeItemId: string | null
}
export type GroupMove = {
  kind: 'group'
  status: Item['status']
  groupName: string | null
  beforeGroupName?: string | null
  ifVersion: number
}
export type WorkItemMove = ItemMove | GroupMove
export type DragData = {
  kind: 'item' | 'group' | 'column'
  status: Item['status']
  groupName: string | null
  itemId?: string
  label: string
}

// 使用完整快照查找下一项，搜索只改变可见范围，不能把隐藏记录从顺序里删掉。
export function resolveWorkItemMove(
  snapshot: BoardData['snapshot'],
  source: DragData,
  target: DragData,
  after: boolean
): WorkItemMove | null {
  if (source.kind === 'group') {
    if (
      target.kind !== 'group' ||
      source.status !== target.status ||
      source.groupName === target.groupName
    ) {
      return null
    }
    const order = snapshot.groupOrders[source.status]
    if (
      !order ||
      !order.names.includes(source.groupName) ||
      !order.names.includes(target.groupName)
    ) {
      return null
    }
    const peers = order.names.filter((name) => name !== source.groupName)
    const beforeGroupName = peers[peers.indexOf(target.groupName) + (after ? 1 : 0)]
    const next = [...peers]
    next.splice(
      beforeGroupName === undefined ? next.length : next.indexOf(beforeGroupName),
      0,
      source.groupName
    )
    if (next.every((name, index) => name === order.names[index])) {
      return null
    }
    return {
      kind: 'group',
      status: source.status,
      groupName: source.groupName,
      beforeGroupName,
      ifVersion: order.version
    }
  }
  if (source.kind !== 'item') {
    return null
  }
  const item = snapshot.items.find((entry) => entry.id === source.itemId)
  if (!item || source.itemId === target.itemId) {
    return null
  }
  const groupName = target.kind === 'column' ? item.groupName : target.groupName
  const anchor = snapshot.items.find((entry) => entry.id === target.itemId)
  if (target.kind === 'item' && !anchor) {
    return null
  }
  if (
    target.kind === 'item' &&
    anchor?.priority !== item.priority &&
    item.status === target.status &&
    item.groupName === groupName
  ) {
    return null
  }
  const peers = snapshot.items.filter(
    (entry) =>
      entry.priority === item.priority &&
      entry.status === target.status &&
      entry.groupName === groupName &&
      entry.id !== item.id
  )
  const anchorIndex = peers.findIndex((entry) => entry.id === target.itemId)
  if (target.kind === 'item' && anchor?.priority === item.priority && anchorIndex === -1) {
    return null
  }
  const beforeItemId =
    target.kind === 'item' && anchorIndex !== -1
      ? (peers[anchorIndex + (after ? 1 : 0)]?.id ?? null)
      : null
  if (item.status === target.status && item.groupName === groupName) {
    const current = snapshot.items.filter(
      (entry) =>
        entry.priority === item.priority &&
        entry.status === item.status &&
        entry.groupName === item.groupName
    )
    if (
      (current[current.findIndex((entry) => entry.id === item.id) + 1]?.id ?? null) === beforeItemId
    ) {
      return null
    }
  }
  return {
    kind: 'item',
    item,
    targetStatus: target.status,
    targetGroupName: groupName,
    beforeItemId
  }
}
