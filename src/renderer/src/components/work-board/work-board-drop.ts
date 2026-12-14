import { normalizeVersionKey } from '../../../../shared/work-items/release-calendar'
import { mergeWorkGroupNames } from '../../../../shared/work-items/work-group-order'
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
  projectedGroupNames?: (string | null)[]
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

export type CommandStatus = Exclude<Item['status'], 'done' | 'canceled'>

export function resolveCommandListMove(
  items: readonly Pick<Item, 'id' | 'version' | 'status'>[],
  section: readonly Pick<Item, 'id' | 'status'>[],
  {
    id,
    sectionStatus,
    anchorId,
    after,
    decisionsOnly
  }: {
    id: string
    sectionStatus: CommandStatus
    anchorId: string | null
    after: boolean
    decisionsOnly?: boolean
  }
) {
  const sourceIndex = items.findIndex((entry) => entry.id === id)
  const item = items[sourceIndex]
  if (
    !item ||
    id === anchorId ||
    item.status === 'done' ||
    item.status === 'canceled' ||
    (decisionsOnly && sectionStatus !== 'in_review')
  ) {
    return null
  }
  const targetStatus = decisionsOnly ? item.status : sectionStatus
  const peers = section.filter((entry) => entry.id !== item.id)
  const anchor = peers.findIndex((entry) => entry.id === anchorId)
  if (anchorId !== null && anchor === -1) {
    return null
  }
  const index = anchorId === null ? peers.length : anchor + Number(after)
  // 指挥舱混排不同版本及投影状态，只有真实状态相符的卡片能作为持久化锚点。
  const beforeItemId = peers.slice(index).find((entry) => entry.status === targetStatus)?.id ?? null
  if (item.status === targetStatus) {
    const current = section.findIndex((entry) => entry.id === id)
    const nextStored =
      items.slice(sourceIndex + 1).find((entry) => entry.status === targetStatus)?.id ?? null
    if (index === current || beforeItemId === nextStored) {
      return null
    }
  }
  return { id: item.id, ifVersion: item.version, targetStatus, beforeItemId }
}

export function columnGroupNames(snapshot: BoardData['snapshot'], status: Item['status']) {
  return mergeWorkGroupNames(
    snapshot.groupOrders[status].names,
    snapshot.items
      .filter((item) => (item.display?.status ?? item.status) === status)
      .map((item) => item.groupName)
  )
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
    const names = columnGroupNames(snapshot, source.status)
    if (!names.includes(source.groupName) || !names.includes(target.groupName)) {
      return null
    }
    const peers = names.filter((name) => name !== source.groupName)
    const beforeGroupName = peers[peers.indexOf(target.groupName) + Number(after)]
    if (beforeGroupName === names[names.indexOf(source.groupName) + 1]) {
      return null
    }
    const stored = new Set(order.names)
    const projectedGroupNames = names.filter((name) => !stored.has(name))
    return {
      kind: 'group',
      status: source.status,
      groupName: source.groupName,
      beforeGroupName,
      ...(projectedGroupNames.length ? { projectedGroupNames } : {}),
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
  let groupName = target.kind === 'column' ? item.groupName : target.groupName
  // 拖入「无版本」时既不复制旧的非版本名称，也不抹掉同类历史任务的原值。
  if (target.kind !== 'column' && !normalizeVersionKey(groupName ?? '')) {
    groupName = normalizeVersionKey(item.groupName ?? '') ? null : item.groupName
  }
  const anchor = snapshot.items.find((entry) => entry.id === target.itemId)
  if (target.kind === 'item' && !anchor) {
    return null
  }
  const sameGroup =
    (item.display?.status ?? item.status) === target.status && item.groupName === groupName
  if (target.kind === 'item' && anchor?.priority !== item.priority && sameGroup) {
    return null
  }
  const current = snapshot.items.filter(
    (entry) =>
      entry.priority === item.priority &&
      (entry.display?.status ?? entry.status) === target.status &&
      entry.groupName === groupName
  )
  const peers = current.filter((entry) => entry.id !== item.id)
  const anchorIndex = peers.findIndex((entry) => entry.id === target.itemId)
  if (
    target.kind === 'item' &&
    anchor?.groupName === groupName &&
    anchor.priority === item.priority &&
    anchorIndex === -1
  ) {
    return null
  }
  const insertionIndex = anchorIndex === -1 ? peers.length : anchorIndex + Number(after)
  if (sameGroup && current.findIndex((entry) => entry.id === item.id) === insertionIndex) {
    return null
  }
  // 存储按真实状态排序，越过投影卡片，取落点之后第一张能作为锚点的记录。
  const beforeItemId =
    peers.slice(insertionIndex).find((entry) => entry.status === target.status)?.id ?? null
  return {
    kind: 'item',
    item,
    targetStatus: target.status,
    targetGroupName: groupName,
    beforeItemId
  }
}
