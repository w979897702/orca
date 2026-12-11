import {
  FEATURE_USAGE_CATALOG,
  usageCategories,
  usageSources,
  type FeatureUsageSource
} from './feature-usage-catalog'

type Counts = Partial<Record<FeatureUsageSource, number>>
type Times = Partial<Record<FeatureUsageSource, string>>
type Bucket = { bySource: Counts; lastBySource: Times }
export type FeatureUsageStore = {
  version: 1
  startedAt: string
  features: Record<
    string,
    Bucket & {
      total: number
      firstUsedAt: string
      lastUsedAt: string
      daily: Record<string, Bucket>
    }
  >
}
export type UsageOptions = {
  range: '7d' | '30d' | 'all'
  scope: 'human' | FeatureUsageSource | 'all'
  includeCli?: boolean
  category?: string
}

export function localUsageDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
}
export function queryFeatureUsageReport(
  store: FeatureUsageStore,
  options: UsageOptions = { scope: 'human', range: '30d' },
  now = new Date()
) {
  const sources = usageSources.filter(
    (s) =>
      options.scope === 'all' ||
      s === options.scope ||
      (s === 'cli' ? options.includeCli : options.scope === 'human')
  )
  const start = new Date(now)
  start.setDate(start.getDate() - (options.range === '7d' ? 6 : 29))
  const first = localUsageDay(start),
    last = localUsageDay(now)
  const rows = FEATURE_USAGE_CATALOG.filter(
    (f) =>
      (!options.category || f.category === options.category) &&
      sources.some((s) => f.surfaces.includes(s))
  ).map((f) => {
    const data = store.features[f.id]
    const buckets = !data
      ? []
      : options.range === 'all'
        ? [data]
        : Object.entries(data.daily)
            .filter(([day]) => day >= first && day <= last)
            .map(([, bucket]) => bucket)
    const bySource: Counts = {}
    let count = 0,
      lastUsedAt = ''
    for (const bucket of buckets) {
      for (const s of sources) {
        const n = bucket.bySource[s] ?? 0
        if (n) {
          count += n
          bySource[s] = (bySource[s] ?? 0) + n
          const timestamp = bucket.lastBySource[s] ?? ''
          if (timestamp > lastUsedAt) {
            lastUsedAt = timestamp
          }
        }
      }
    }
    return { ...f, count, bySource, lastUsedAt }
  })
  const topUsed = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count)
  const zeroOrLowUsed = rows.filter((r) => r.count <= 2).sort((a, b) => a.count - b.count)
  const categories = Object.entries(usageCategories).map(([id, label]) => ({
    id,
    label,
    count: rows.filter((r) => r.category === id).reduce((n, r) => n + r.count, 0)
  }))
  return {
    options,
    sources,
    startedAt: store.startedAt,
    total: rows.reduce((n, r) => n + r.count, 0),
    featureCount: rows.length,
    used: topUsed.length,
    zero: rows.length - topUsed.length,
    topUsed,
    zeroOrLowUsed,
    categories
  }
}
export function formatFeatureUsageMarkdown(r: ReturnType<typeof queryFeatureUsageReport>) {
  return [
    '# 任务中心使用统计',
    `统计起点 ${r.startedAt} · 时间窗 ${r.options.range} · 来源 ${r.sources.join('、')} · 模块 ${r.options.category ?? '全部'}`,
    `共 ${r.total} 次，已使用 ${r.used}/${r.featureCount} 项，零使用 ${r.zero} 项`,
    '## 模块统计',
    ...r.categories.map((c) => `- ${c.label} · ${c.count} 次`),
    '## 使用排行',
    ...r.topUsed.map(
      (f) =>
        `- ${f.label} · ${f.count} 次 · ${Object.entries(f.bySource)
          .map(([s, n]) => `${s} ${n}`)
          .join(' / ')} · ${f.lastUsedAt}`
    ),
    '## 低频候选（0–2 次）',
    ...r.zeroOrLowUsed.map((f) => `- ${f.label} · ${f.locationHint} · ${f.count} 次`)
  ].join('\n')
}
