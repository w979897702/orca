import { daysSinceRelease } from './data-review'
import { expect, it } from 'vitest'
import { buildDailyBrief, formatDailyBriefMarkdown } from './daily-brief'
import type { WorkPrStatus } from './pr-status'

type Input = Parameters<typeof buildDailyBrief>[0]
type Item = Input['items'][number]
const today = '2026-12-09'
function work(n: number, patch: Partial<Item> = {}): Item {
  return {
    id: String(n),
    identifier: `WORK-${n}`,
    title: `任务 ${n}`,
    priority: 'medium',
    status: 'in_progress',
    groupName: '2.2.0',
    workflowPreset: 'quick_fix',
    workflowStages: {},
    deliverySummary: null,
    ...patch
  }
}
function pr(n: number, ciState: WorkPrStatus['ciState']): WorkPrStatus {
  return {
    url: `https://github.com/demo/app/pull/${n}`,
    state: 'OPEN',
    reviewState: 'changes_requested',
    ciState,
    needsAttention: true,
    commentCount: 0,
    failedChecks: [],
    fetchedAt: today
  }
}

it('按节点和阻塞优先级汇总，排除已结束事项与 CI 失败的收口候选', () => {
  const ci = pr(2, 'failing')
  const review = pr(3, 'passing')
  const brief = buildDailyBrief({
    today,
    items: [
      work(1, { waiting: true }),
      work(2, { status: 'in_review', deliverySummary: { prUrls: [review.url, ci.url] } }),
      work(3, { deliverySummary: { prUrls: [review.url] } }),
      work(4, { groupName: '219', status: 'in_review' }),
      work(5, {
        workflowStages: { review_deliver: { status: 'in_progress' } },
        priority: 'urgent'
      }),
      work(6, {
        groupName: '218',
        status: 'done',
        waiting: true,
        deliverySummary: { prUrls: [ci.url] }
      }),
      work(7, { status: 'canceled' }),
      work(8, { status: 'done' }),
      work(9, { groupName: '218', title: '2.1.8 版本上线数据复盘', status: 'in_progress' })
    ],
    calendar: {
      versions: [
        { version: '218', label: '2.1.8', source: 'feishu', releaseDate: '2026-12-01' },
        { version: '219', label: '2.1.9', source: 'manual', releaseDate: '2026-12-08' },
        {
          version: '220',
          label: '2.2.0',
          source: 'manual',
          qaDate: '2026-12-07',
          freezeDate: '2026-12-12'
        },
        { version: '221', label: '2.2.1', source: 'manual', qaDate: '2026-12-13' }
      ]
    },
    prStatuses: { [ci.url]: ci, [review.url]: review },
    schedule: {
      unreadDiff: {
        isInitial: false,
        added: [{ recordId: '1', title: '通知', includesCurrentUser: false, version: '220' }],
        versionChanged: [{ recordId: '2', title: '登录', fromVersion: '219', toVersion: '220' }],
        updated: []
      }
    }
  })
  expect(
    brief.urgentVersions.map((v) => [v.version, v.milestone, v.days, v.done, v.total])
  ).toEqual([
    ['219', 'release', -1, 0, 1],
    ['220', 'freeze', 3, 1, 5]
  ])
  expect(brief.blockers.map((b) => [b.item.id, b.reason])).toEqual([
    ['2', 'ci'],
    ['3', 'review'],
    ['1', 'waiting']
  ])
  expect(brief.readyToFinish.map((item) => item.id)).toEqual([])
  expect(brief.scheduleChanges).toEqual({ count: 2, added: 1, moved: 1, updated: 0 })
  expect(brief.totalFocusCount).toBe(10)
  expect(formatDailyBriefMarkdown(brief)).toEqual(
    [
      '## 今日焦点 · 2026-12-09',
      '',
      '### 临近版本',
      '- 2.1.9 · 2026-12-08 发版（逾期 1 天） · 已完成 0/1（0%） · 待拍板 1 项',
      '- 2.2.0 · 2026-12-12 封板 · 已完成 1/5（20%） · 待拍板 2 项',
      '',
      '### 待拍板',
      '- WORK-4 任务 4',
      '',
      '### 高优阻塞',
      '- CI 失败 · WORK-2 任务 2',
      '- Review 需修改 · WORK-3 任务 3',
      '- 等待回复 · WORK-1 任务 1',
      '',
      '### 排期新变动',
      '- 2 项未读 · 新增 1 · 移期 1 · 更新 0',
      '',
      '### 上线后数据观察',
      '- 2.1.8 · T+7 · 已上线 8 天',
      '- 2.1.9 · T+1 · 已上线 1 天'
    ].join('\n')
  )
})

it('按自然日切换复盘主操作与提醒，只展示最近三十天的最高未观察窗口', () => {
  const releaseDate = '2026-12-01'
  const versions = [{ version: '215', label: '2.1.5', source: 'manual' as const, releaseDate }]
  const check = (date: string, ack = {}) => {
    const brief = buildDailyBrief({
      items: [],
      calendar: { versions },
      prStatuses: {},
      today: date,
      dataReviewAcks: { 215: ack }
    })
    return [daysSinceRelease(releaseDate, date) >= 1, brief.dataReviews.map((v) => v.window)]
  }
  expect(check('2026-11-30')).toEqual([false, []])
  expect(check(releaseDate)).toEqual([false, []])
  expect(check('2026-12-02')).toEqual([true, ['t1']])
  expect(check('2026-12-04')).toEqual([true, ['t3']])
  expect(check('2026-12-07', { t3: 'ack' })).toEqual([true, []])
  expect(check('2026-12-08', { t3: 'ack' })).toEqual([true, ['t7']])
  expect(check('2026-12-08', { t7: 'ack' })).toEqual([true, []])
  expect(check('2027-01-01')).toEqual([true, []])
})
