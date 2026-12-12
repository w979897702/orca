import { describe, expect, it } from 'vitest'
import { resolveCommandListMove } from './work-board-drop'

import {
  commandOverview,
  filterCommandItems,
  placePinnedWork,
  visibleCommandItems
} from './work-board-command-items'
import type { Item } from './work-board-rpc'

describe('指挥舱排序', () => {
  const source = { id: 'source', status: 'in_review', version: 7, groupName: '2.1' } as const
  const anchor = { id: 'anchor', status: 'in_review', version: 1, groupName: '2.2' } as const
  const projected = { id: 'projected', status: 'in_progress', version: 2 } as const
  const hidden = { id: 'hidden', status: 'in_review', version: 1, groupName: '2.3' } as const
  const section = [source, anchor, projected, hidden]
  const drop = {
    id: source.id,
    sectionStatus: 'in_review',
    anchorId: anchor.id,
    after: true
  } as const

  it('向下插入时越过投影，保留筛选隐藏的跨版本锚点', () => {
    expect(resolveCommandListMove(section, section, drop)).toEqual({
      id: 'source',
      ifVersion: 7,
      targetStatus: 'in_review',
      beforeItemId: 'hidden'
    })
    expect(resolveCommandListMove(section, section, { ...drop, after: false })).toBeNull()
  })

  it('跨状态移到空分区或投影所在分区的原位置仍提交', () => {
    expect(
      resolveCommandListMove(section, [], { ...drop, sectionStatus: 'pending', anchorId: null })
    ).toEqual({
      id: 'source',
      ifVersion: 7,
      targetStatus: 'pending',
      beforeItemId: null
    })
    const onHidden = { ...drop, id: projected.id, anchorId: hidden.id, after: false }
    expect(resolveCommandListMove(section, section, onHidden)).toEqual({
      id: 'projected',
      ifVersion: 2,
      targetStatus: 'in_review',
      beforeItemId: 'hidden'
    })
    expect(
      resolveCommandListMove(section, section, { ...onHidden, decisionsOnly: true })
    ).toBeNull()
    expect(
      resolveCommandListMove(section, [], {
        ...drop,
        id: projected.id,
        sectionStatus: 'in_progress',
        anchorId: null
      })
    ).toBeNull()
  })
})

describe('指挥舱固定顺序', () => {
  const items = (
    [
      { id: 'a', title: '支付', status: 'todo', groupName: '2.1.5' },
      { id: 'b', title: '发布', status: 'in_review', groupName: '2.1.6' },
      { id: 'c', title: '归档', status: 'done', groupName: '2.1.6' },
      { id: 'd', title: '回归', status: 'in_review', groupName: '2.1.7' },
      { id: 'e', title: '排期', status: 'todo', groupName: '2.1.7' }
    ] satisfies Pick<Item, 'id' | 'title' | 'status' | 'groupName'>[]
  ).map((item): Item => ({
    ...item,
    identifier: item.id,
    priority: 'none',
    description: '',
    assignee: 'user',
    workflowPreset: 'standard',
    workflowStages: {},
    autoPilotUntil: null,
    deliverySummary: null,
    crossReviewMode: 'auto',
    version: 1,
    workspaceId: null,
    workspaceBinding: 'none',
    todoTotal: 0,
    todoCount: 0
  }))
  it('固定项只出现一次，跨版本和待拍板筛选仍保留，关键词匹配全部分区', () => {
    const pins = ['c', 'a', 'b']
    const { groups, decisions } = filterCommandItems(items, '', '217', {}, pins)
    expect(visibleCommandItems(groups, false, true).map((i) => i.id)).toEqual([
      'c',
      'a',
      'b',
      'd',
      'e'
    ])
    expect(visibleCommandItems(groups, true, false).map((i) => i.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(decisions.map((i) => i.id)).toEqual(['b', 'd'])
    expect(commandOverview(items, pins, {}).decisionCount).toBe(2)
    expect(commandOverview(items, [], {}).decisionCount).toBe(2)
    expect(groups.in_review).toHaveLength(1)
    expect(filterCommandItems(items, '', '216', {}, pins).groups.in_review).toHaveLength(0)
    const search = filterCommandItems(items, '支付', '217', {}, pins)
    expect(search.groups.in_review).toHaveLength(0)
    expect(visibleCommandItems(search.groups, true, true).map((i) => i.id)).toEqual(['a'])
    const all = filterCommandItems(items, '', null, {}, pins)
    expect(visibleCommandItems(all.groups, false, true).map((i) => i.id)).toEqual([
      'c',
      'a',
      'b',
      'd',
      'e'
    ])
  })
  it('向上或向下拖放均按锚点落位，保留隐藏固定项的相对顺序', () => {
    expect(placePinnedWork(['a', 'hidden', 'b'], 'b', 'a', false)).toEqual(['b', 'a', 'hidden'])
    expect(placePinnedWork(['a', 'hidden', 'b'], 'a', 'b', true)).toEqual(['hidden', 'b', 'a'])
    expect(placePinnedWork(['a', 'b'], 'c', 'b', false)).toEqual(['a', 'c', 'b'])
  })
})
