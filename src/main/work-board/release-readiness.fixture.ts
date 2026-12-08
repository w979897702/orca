import type { boardVersions } from '../../shared/work-items/release-readiness'

export const releaseWorks = [
  {
    identifier: 'WORK-1',
    title: '说明',
    status: 'done',
    groupName: '215',
    deliverySummary: {
      reviewStatus: 'passed',
      prUrls: ['https://example.org/pr/1', 'https://example.org/pr/2']
    }
  },
  {
    identifier: 'WORK-2',
    title: '支付',
    status: 'in_progress',
    waiting: true,
    groupName: 'v2.1.5',
    deliverySummary: { risks: ['回归待确认', '依赖升级'] }
  },
  {
    identifier: 'WORK-3',
    title: '筛选',
    status: 'todo',
    display: { status: 'in_progress' },
    groupName: 'release/2.1.5',
    deliverySummary: null
  },
  {
    identifier: 'WORK-4',
    title: '其他版本',
    status: 'done',
    groupName: '216',
    deliverySummary: null
  }
] satisfies Parameters<typeof boardVersions>[0]

export const releaseCalendar = [
  {
    version: '215',
    label: '2.1.5',
    source: 'manual',
    qaDate: '2026-12-07',
    freezeDate: '2026-12-09',
    releaseDate: '2026-12-11'
  }
] satisfies Parameters<typeof boardVersions>[1]
