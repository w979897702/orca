import { describe, expect, it } from 'vitest'
import { resolveCommandListMove } from './work-board-drop'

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
