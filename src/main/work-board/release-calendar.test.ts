import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  collectReleaseEvents,
  compareReleaseVersions,
  mergeReleaseVersions,
  normalizeFeishuCalendarEvents,
  normalizeVersionKey,
  releaseCountdown
} from '../../shared/work-items/release-calendar'
import { parseLarkResponse, ReleaseCalendarService } from './release-calendar-service.mjs'
import {
  buildReleaseMonthGrid,
  mergeCalendarMonthEvents,
  shiftMonthKey
} from '../../shared/work-items/release-calendar-grid'

describe('版本日历', () => {
  it('把全天与上海时区的定时日程转成闭区间，保留普通阶段并按 ID 去重', () => {
    const allDay = (summary: string, start: string, end: string) => ({
      summary,
      start_time: { date: start },
      end_time: { date: end }
    })
    const timed = (summary: string, start: string, end: string) => ({
      summary,
      start_time: { timestamp: Date.parse(start) / 1000 },
      end_time: { timestamp: Date.parse(end) / 1000 }
    })
    const review = {
      event_id: 'review',
      ...allDay('12/06 10:30:45 WORK-122 · 2.1.5 需求详评', '2026-12-06', '2026-12-09')
    }
    const events = normalizeFeishuCalendarEvents([
      allDay('版本讨论', '2026-12-06', '2026-12-07'),
      review,
      review,
      timed('220 验收', '2026-12-07T16:00:00Z', '2026-12-09T16:00:00Z'),
      timed('上线 218', '2026-12-10T15:59:59Z', '2026-12-10T16:00:01Z'),
      timed('跨年会', '2026-12-31T16:00:00Z', '2026-12-31T16:00:00Z'),
      allDay('无效日期', '2026-02-30', '2026-03-02'),
      { summary: '缺少结束日期', start_time: { date: '2026-12-01' } },
      ...['cancelled', 'canceled'].map((status) => ({ ...review, event_id: status, status }))
    ])
    expect(
      events.map(({ id, startDate, endDate, version, milestone }) => [
        id,
        startDate,
        endDate,
        version,
        milestone
      ])
    ).toEqual([
      ['review', '2026-12-06', '2026-12-08', '215', undefined],
      ['版本讨论::2026-12-06::2026-12-06', '2026-12-06', '2026-12-06', undefined, undefined],
      ['220 验收::2026-12-08::2026-12-09', '2026-12-08', '2026-12-09', '220', 'qa'],
      ['上线 218::2026-12-10::2026-12-11', '2026-12-10', '2026-12-11', '218', 'release'],
      ['跨年会::2027-01-01::2027-01-01', '2027-01-01', '2027-01-01', undefined, undefined]
    ])
  })

  it('跨周截断首尾，安排并行版本并复用已空出的泳道', () => {
    const feishu = normalizeFeishuCalendarEvents([
      {
        event_id: 'review',
        summary: '2.1.5 需求详评',
        start_time: { date: '2026-12-12' },
        end_time: { date: '2026-12-16' }
      },
      {
        event_id: 'qa',
        summary: '2.2.0 验收',
        start_time: { date: '2026-12-14' },
        end_time: { date: '2026-12-18' }
      }
    ])
    const events = mergeCalendarMonthEvents(
      feishu,
      [
        {
          version: '220',
          label: '2.2.0',
          source: 'manual',
          qaDate: '2026-12-14',
          freezeDate: '2026-12-16'
        }
      ],
      { qa: '提测', freeze: '封板', release: '发版' }
    )
    const weeks = buildReleaseMonthGrid('2026-12', events, '2026-12-14')
    expect(weeks).toHaveLength(5)
    expect(weeks[0].days[0]).toEqual({
      date: '2026-11-30',
      dayNum: 30,
      inMonth: false,
      isToday: false
    })
    expect(weeks[2].days[0]).toEqual({
      date: '2026-12-14',
      dayNum: 14,
      inMonth: true,
      isToday: true
    })
    expect(
      weeks.flatMap(({ segments }) =>
        segments.map(({ event, startCol, endCol, isStart, isEnd, lane }) => [
          event.id,
          startCol,
          endCol,
          isStart,
          isEnd,
          lane
        ])
      )
    ).toEqual([
      ['review', 6, 7, true, false, 0],
      ['review', 1, 2, false, true, 0],
      ['qa', 1, 4, true, true, 1],
      ['manual:220:freeze:2026-12-16', 3, 3, true, true, 0]
    ])
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01')
    expect(buildReleaseMonthGrid('2026-08', [], '').length).toBe(6)
    expect(buildReleaseMonthGrid('2027-02', [], '').length).toBe(5)
  })
  it('从飞书原生响应和 CLI 成功响应中读取日历数据', () => {
    const data = { calendar_list: [] }
    expect(parseLarkResponse(JSON.stringify({ code: 0, data, msg: 'success' }))).toEqual(data)
    expect(parseLarkResponse(JSON.stringify({ ok: true, data }))).toEqual(data)
  })

  it('失败响应透传飞书错误，缺少数据时提示响应不完整', () => {
    expect(() => parseLarkResponse('{"code":1,"data":{},"msg":"日历不存在"}')).toThrow('日历不存在')
    const error = { subtype: 'missing_scope', message: '缺少日历读取权限' }
    expect(() => parseLarkResponse(JSON.stringify({ ok: false, msg: '请求失败', error }))).toThrow(
      expect.objectContaining({ message: error.message, lark: error })
    )
    expect(() => parseLarkResponse('{"code":0}')).toThrow('飞书日历响应不完整')
  })

  it('跳过缺少 items 的空时间段，拒绝显式返回的非数组 items', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'release-calendar-'))
    try {
      const windows: unknown[] = [
        {},
        { items: [{ summary: '215 发版', start_time: { date: '2026-12-10' } }] }
      ]
      const service = new ReleaseCalendarService(dir, async (args: string[]) => {
        if (args[0] === 'calendars') {
          return {
            calendar_list: [{ calendar_id: 'release-id', summary: '版本日历', type: 'shared' }]
          }
        }
        return windows.shift() ?? {}
      })
      expect(await service.sync()).toMatchObject({
        health: { status: 'ready' },
        versions: [{ version: '215', releaseDate: '2026-12-10' }]
      })
      windows.push({ items: null })
      expect((await service.sync()).health).toMatchObject({
        status: 'error',
        message: '飞书响应缺少日程列表'
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('版本号自然倒序排列，合并飞书和手动排期后仍是最新版本在前', () => {
    const feishu = ['135', '220', '150', '218'].map((version) => ({
      version,
      label: version,
      source: 'feishu' as const
    }))
    const manual = ['155', '1000', '140', '215'].map((version) => ({
      version,
      label: version === '1000' ? '10.0.0' : version,
      source: 'manual' as const
    }))
    const expected = ['1000', '220', '218', '215', '155', '150', '140', '135']
    expect([...feishu, ...manual].sort(compareReleaseVersions).map((row) => row.version)).toEqual(
      expected
    )
    expect(mergeReleaseVersions(feishu, manual).map((row) => row.version)).toEqual(expected)
  })

  it('历史分组与飞书版本号互通，非版本分组保持独立', () => {
    for (const label of ['215', '2.1.5', 'v2.1.5', 'V215', 'release/215', '2.1.5 提测']) {
      expect(normalizeVersionKey(label)).toBe('215')
    }
    expect(normalizeVersionKey('WORK-215')).toBeNull()
  })

  it('把全天日程和跨上海零点的定时日程合并到同一个版本，忽略取消日程', () => {
    expect(
      collectReleaseEvents([
        { summary: '2026-12-03 10:30 · v2.1.5 回归', start_time: { date: '2026-12-03' } },
        {
          summary: '215_code_freeze',
          start_time: { timestamp: String(Date.parse('2026-12-06T16:00:00Z') / 1000) }
        },
        { summary: '发布 2.1.5', start_time: { date: '2026-12-09' } },
        { summary: '215 上线', status: 'cancelled', start_time: { date: '2026-12-12' } },
        { summary: '提测沟通', start_time: { date: '2026-12-08' } }
      ])
    ).toEqual([
      {
        version: '215',
        label: '2.1.5',
        source: 'feishu',
        qaDate: '2026-12-03',
        freezeDate: '2026-12-07',
        releaseDate: '2026-12-09'
      }
    ])
  })

  it('按阶段推进，紧迫阈值含第二天，缺少发版日的版本不会提前标为已发版', () => {
    const dates = { qaDate: '2026-12-04', freezeDate: '2026-12-07', releaseDate: '2026-12-12' }
    expect(releaseCountdown(dates, '2026-12-01')).toEqual({
      milestone: 'qa',
      days: 3,
      urgency: 'normal'
    })
    expect(releaseCountdown(dates, '2026-12-05')).toEqual({
      milestone: 'freeze',
      days: 2,
      urgency: 'urgent'
    })
    expect(releaseCountdown(dates, '2026-12-12')).toEqual({
      milestone: 'release',
      days: 0,
      urgency: 'urgent'
    })
    expect(releaseCountdown(dates, '2026-12-13')).toEqual({ urgency: 'released' })
    expect(releaseCountdown({ qaDate: dates.qaDate }, '2026-12-13')).toBeNull()
  })

  it('同步过程中保存的手动节点优先，授权失效保留缓存，删除覆盖恢复飞书日期', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'release-calendar-'))
    try {
      let denied = false
      const service = new ReleaseCalendarService(dir, async (args: string[]) => {
        if (denied) {
          throw Object.assign(new Error('scope'), {
            lark: {
              type: 'authorization',
              subtype: 'missing_scope',
              message: 'calendar:calendar:read'
            }
          })
        }
        if (args[0] === 'calendars') {
          return {
            calendar_list: [{ calendar_id: 'release-id', summary: '移动端发版', type: 'shared' }]
          }
        }
        return {
          items: [
            { summary: 'v2.1.5 提测', start_time: { date: '2026-12-04' } },
            { summary: 'v2.1.5 封板', start_time: { date: '2026-12-07' } },
            { summary: 'v2.1.5 发版', start_time: { date: '2026-12-12' } }
          ]
        }
      })
      const syncing = service.sync()
      service.saveVersion({ version: '215', freezeDate: '2026-12-09', qaDate: undefined })
      const synced = await syncing
      const expected = {
        version: '215',
        label: '215',
        source: 'merged',
        qaDate: '2026-12-04',
        freezeDate: '2026-12-09',
        releaseDate: '2026-12-12'
      }
      expect(synced.versions).toEqual([expected])
      denied = true
      const failed = await service.sync()
      expect(failed.health).toMatchObject({
        status: 'missing_scope',
        fixCommand: 'lark-cli auth login --scope "calendar:calendar:read"'
      })
      expect(failed.lastSyncedAt).toBe(synced.lastSyncedAt)
      expect(new ReleaseCalendarService(dir).get().versions).toEqual([expected])
      expect(service.deleteVersion({ version: 'v2.1.5' }).versions[0]).toMatchObject({
        source: 'feishu',
        freezeDate: '2026-12-07'
      })
      expect(
        JSON.parse(readFileSync(path.join(dir, 'release-calendar.json'), 'utf8')).manualVersions
      ).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
