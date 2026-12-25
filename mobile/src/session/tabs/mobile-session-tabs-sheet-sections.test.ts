import { expect, it } from 'vitest'
import {
  groupMobileSessionSplitTabs,
  type MobileSessionTabGroup,
  type MobileSessionTabRow
} from './mobile-session-tab-rows'
import {
  finishedMobileSessionTabs,
  mobileSessionTabSections,
  placeMobileSessionTabEntries
} from './mobile-session-tabs-sheet-sections'

const now = 2 * 24 * 60 * 60 * 1000

function chat(id: string, group: MobileSessionTabGroup = 'other'): MobileSessionTabRow {
  return {
    tab: {
      type: 'agent-session',
      id,
      sessionId: 'session-' + id,
      title: id,
      agent: 'codex',
      isActive: false
    },
    title: id,
    agentId: 'codex',
    group,
    dotState: group === 'needs-you' ? 'waiting' : group === 'working' ? 'working' : 'done',
    timeAt: 1,
    unread: false,
    stateWord: '',
    askWord: '',
    content: ''
  }
}

function terminal(id: string, parentTabId?: string): MobileSessionTabRow {
  return {
    ...chat(id),
    tab: {
      type: 'terminal',
      id,
      parentTabId,
      terminal: id,
      title: id,
      isActive: false,
      agentStatus: {
        agentType: 'codex',
        paneKey: id,
        state: 'done',
        prompt: '',
        updatedAt: 1,
        stateStartedAt: 1,
        stateHistory: [],
        providerSession: { key: 'session_id', id: 'provider-' + id }
      }
    }
  }
}

function sections(rows: MobileSessionTabRow[], key: string | null) {
  const entries = groupMobileSessionSplitTabs(rows)
  return mobileSessionTabSections(entries, placeMobileSessionTabEntries(entries, now, null, key))
}

it.each(['needs-you', 'working', 'other'] as const)(
  '主对话状态为 %s 时只在首组展示，保留原行',
  (group) => {
    const main = chat('main', group)
    const result = sections(
      [chat('a', 'working'), chat('b', 'needs-you'), chat('c'), main],
      'orca:chat:session-main'
    )
    expect(
      result.map((section) => [section.group, section.entries.map((entry) => entry.key)])
    ).toEqual([
      ['coordinator', ['main']],
      ['needs-you', ['b']],
      ['working', ['a']],
      ['other', ['c']]
    ])
    expect(result[0].entries[0]).toEqual({ kind: 'tab', key: 'main', tab: main })
  }
)

it.each(['orca:terminal:split', 'provider-right'])(
  '通过 %s 识别整组分屏，批关保留主对话',
  (key) => {
    const rows = [chat('a'), terminal('left', 'split'), terminal('right', 'split')]
    expect(sections(rows, key)[0]).toMatchObject({
      group: 'coordinator',
      entries: [{ kind: 'split', key: 'split' }],
      older: []
    })
    expect(finishedMobileSessionTabs(rows, null, key).map((row) => row.tab.id)).toEqual(['a'])
  }
)

it('超过一天的主对话不折叠、不批关，未绑定时照常折叠已读标签', () => {
  const rows = [terminal('main'), ...Array.from({ length: 9 }, (_, i) => chat(String(i)))]
  const key = 'orca:terminal:main'
  const pinned = sections(rows, key)
  expect(pinned[0]).toMatchObject({ group: 'coordinator', entries: [{ key: 'main' }], older: [] })
  expect(pinned[1].older).toHaveLength(9)
  expect(finishedMobileSessionTabs(rows, null, key)).toEqual(rows.slice(1))
  const plain = sections(rows, null)
  expect(plain).toHaveLength(1)
  expect(plain[0].group).toBe('other')
  expect(plain[0].older).toHaveLength(10)
  expect(finishedMobileSessionTabs(rows, null, null)).toEqual(rows)
})

it('抽屉内冻结普通标签的分组，主对话绑定迟到或状态变更仍然置顶', () => {
  const key = 'orca:chat:session-main'
  const initial = groupMobileSessionSplitTabs([chat('worker', 'working'), chat('main')])
  const updated = groupMobileSessionSplitTabs([chat('worker'), chat('main', 'needs-you')])
  for (const initialKey of [null, key]) {
    const frozen = placeMobileSessionTabEntries(initial, now, null, initialKey)
    const placed = placeMobileSessionTabEntries(updated, now, null, key, frozen)
    expect(mobileSessionTabSections(updated, placed).map((section) => section.group)).toEqual([
      'coordinator',
      'working'
    ])
  }
  expect(sections([chat('main')], key).map((section) => section.group)).toEqual(['coordinator'])
  expect(sections([chat('main')], 'missing').map((section) => section.group)).toEqual(['other'])
})
