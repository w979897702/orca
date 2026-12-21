import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  getTightestUsageResetAt,
  getTightestUsageSection,
  getUsageHeadlineSection,
  sortUsageRosterProviders
} from './usage-headline-sections'

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function win(usedPercent: number, resetsAt: number | null, windowMinutes = 300): RateLimitWindow {
  return {
    usedPercent,
    windowMinutes,
    resetsAt,
    resetDescription: null
  }
}

function bucket(
  fields: Pick<RateLimitBucket, 'id' | 'group' | 'usedPercent' | 'resetsAt'> & {
    windowMinutes?: number
  }
): RateLimitBucket {
  return {
    name: fields.group ?? '',
    windowMinutes: 10_080,
    resetDescription: null,
    ...fields
  }
}

describe('getTightestUsageResetAt', () => {
  it('returns the tightest primary window reset when under 100%', () => {
    const limits: ProviderRateLimits = {
      provider: 'claude',
      session: win(64, NOW + 2 * HOUR, 300),
      weekly: win(38, NOW + 4 * DAY, 10_080),
      updatedAt: NOW,
      error: null,
      status: 'ok'
    }
    const headline = getTightestUsageSection(limits)
    expect(headline).not.toBeNull()
    expect(getTightestUsageResetAt(limits, headline!)).toBe(NOW + 2 * HOUR)
  })

  it('picks the latest reset among all 100% primary windows and ignores scoped windows', () => {
    const limits: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      buckets: [
        bucket({
          id: 'gemini-5h',
          group: 'Gemini Models',
          usedPercent: 100,
          windowMinutes: 300,
          resetsAt: NOW + 2 * HOUR
        }),
        bucket({
          id: 'gemini-weekly',
          group: 'Gemini Models',
          usedPercent: 100,
          resetsAt: NOW + DAY + 4 * HOUR
        }),
        bucket({
          id: '3p-weekly',
          group: 'Claude and GPT models',
          usedPercent: 100,
          resetsAt: NOW + 6 * DAY
        })
      ],
      updatedAt: NOW,
      error: null,
      status: 'ok'
    }
    const headline = getTightestUsageSection(limits)
    expect(headline).not.toBeNull()
    expect(getTightestUsageResetAt(limits, headline!)).toBe(NOW + DAY + 4 * HOUR)
  })

  it('falls back to a valid reset on another 100% primary window and preserves passed resets', () => {
    const passed = NOW - HOUR
    const limits: ProviderRateLimits = {
      provider: 'codex',
      session: win(100, null, 300),
      weekly: win(100, passed, 10_080),
      updatedAt: NOW,
      error: null,
      status: 'ok'
    }
    const headline = getTightestUsageSection(limits)
    expect(headline).not.toBeNull()
    expect(getTightestUsageResetAt(limits, headline!)).toBe(passed)
  })
})

describe('getUsageHeadlineSection', () => {
  const codex: ProviderRateLimits = {
    provider: 'codex',
    session: win(5, NOW + HOUR),
    weekly: win(16, NOW + 5 * DAY, 10_080),
    updatedAt: NOW,
    error: null,
    status: 'ok'
  }
  const short = bucket({
    id: 'gemini-5h',
    group: 'Gemini Models',
    usedPercent: 30,
    windowMinutes: 300,
    resetsAt: NOW + HOUR
  })
  const week = bucket({
    id: 'gemini-weekly',
    group: 'Gemini Models',
    usedPercent: 12,
    resetsAt: NOW + 5 * DAY
  })
  const other = bucket({
    id: '3p-weekly',
    group: 'Claude and GPT models',
    usedPercent: 100,
    resetsAt: NOW + DAY
  })
  const agy: ProviderRateLimits = {
    ...codex,
    provider: 'antigravity',
    session: null,
    weekly: null,
    buckets: [other, short, week]
  }

  it('底栏与浮层只在 Gemini 主池内选窗，排序仍取主池最高使用量', () => {
    for (const scope of ['primary', 'all'] as const) {
      expect(getUsageHeadlineSection(agy, undefined, scope)?.window).toBe(week)
      expect(getUsageHeadlineSection(agy, undefined, scope, 'weekly')?.window).toBe(week)
      expect(getUsageHeadlineSection(agy, undefined, scope, 'tightest')?.window).toBe(short)
      expect(getUsageHeadlineSection(agy, undefined, scope, '5h')?.window).toBe(short)
    }
    expect(sortUsageRosterProviders([codex, agy])).toEqual([agy, codex])
  })

  it('Codex 选用标准窗口，最紧缺与 5h 可以不同', () => {
    expect(getUsageHeadlineSection(codex, undefined, 'primary', 'weekly')?.window).toBe(
      codex.weekly
    )
    expect(getUsageHeadlineSection(codex, undefined, 'primary', 'tightest')?.window).toBe(
      codex.weekly
    )
    expect(getUsageHeadlineSection(codex, undefined, 'primary', '5h')?.window).toBe(codex.session)
  })

  it('另一个窗口耗尽时优先展示限流和对应的重置时间', () => {
    const spent = { ...short, usedPercent: 100 }
    const limits = { ...agy, buckets: [other, spent, week] }
    expect(getUsageHeadlineSection(limits)?.window).toBe(spent)
    const capped = { ...codex, weekly: win(100, NOW + DAY, 10_080) }
    expect(getUsageHeadlineSection(capped, undefined, 'primary', '5h')?.window).toBe(capped.weekly)
    const both = { ...capped, session: win(100, NOW + HOUR) }
    expect(getUsageHeadlineSection(both)?.window).toBe(capped.weekly)
    expect(getUsageHeadlineSection(both, undefined, 'all', '5h')?.window).toBe(capped.weekly)
    const almost = { ...codex, session: win(99, NOW + HOUR) }
    expect(getUsageHeadlineSection(almost)?.window).toBe(codex.weekly)
  })

  it('只有月度窗口时，两种周期偏好都回退到月度', () => {
    const monthly = win(52, NOW + DAY, 43_200)
    const limits: ProviderRateLimits = {
      ...codex,
      provider: 'mistral-vibe',
      session: null,
      weekly: null,
      monthly
    }
    expect(getUsageHeadlineSection(limits)?.window).toBe(monthly)
    expect(getUsageHeadlineSection(limits, undefined, 'all', '5h')?.window).toBe(monthly)
  })
})
