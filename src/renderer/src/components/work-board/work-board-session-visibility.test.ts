import { expect, it } from 'vitest'
import { partitionWorkSessions } from './work-board-session-visibility'
import {
  workSessionKey,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'

it('保留主控、当前项、活跃或待处理项，只按最后活动时间收起空闲子会话', () => {
  const now = Date.UTC(2026, 0, 1)
  const chat = (id: string, minutes?: number): WorkBoardSession => ({
    kind: 'chat',
    sessionId: id,
    worktreeId: 'work',
    title: id,
    updatedAt: minutes === undefined ? undefined : new Date(now - minutes * 60000).toISOString()
  })
  const main = chat('main'),
    old = chat('old', 31),
    noTime = chat('legacy'),
    recent = chat('recent', 30)
  const statuses = [
    'working',
    'monitoring',
    'waiting',
    'permission',
    'failed',
    'blocked',
    'interrupted'
  ]
  const active = statuses.map((s) => chat(s, 60))
  const newer = chat('updated', 90)
  const sessions = [old, noTime, ...active, main, recent, newer]
  const live = new Map(
    active.map((s) => [workSessionKey(s), { status: s.sessionId, updatedAt: 0 }])
  )
  live.set(workSessionKey(newer), { status: 'done', updatedAt: now })
  const partition = (selected: WorkBoardSession, clock = now) =>
    partitionWorkSessions(sessions, workSessionKey(main), workSessionKey(selected), live, clock)
  expect(partition(main).visibleSessions).toEqual([main, ...active, recent, newer])
  expect(partition(main).hiddenSessions.map((row) => row.session)).toEqual([old, noTime])
  expect(partition(old).visibleSessions).toContain(old)
  expect(partition(main, now + 1).hiddenSessions.map((row) => row.session)).toEqual([
    recent,
    old,
    noTime
  ])
  expect(partition(main).hasExpiringSession).toBe(true)
  expect(partition(main, now + 31 * 60000).hasExpiringSession).toBe(false)
})
