import { mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { writeAtomically } from './atomic-text-file.mjs'
import { FEATURE_USAGE_CATALOG } from '../../shared/work-items/feature-usage-catalog.ts'

const catalog = new Map(FEATURE_USAGE_CATALOG.map((f) => [f.id, f.surfaces]))
function day(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
}
export function createFeatureUsageService(userData, clock = () => new Date()) {
  const directory = path.join(userData, 'work-board')
  const file = path.join(directory, 'feature-usage.json')
  let state, timer, prunedDay
  const empty = () => ({ version: 1, startedAt: clock().toISOString(), features: {} })
  function load() {
    if (!state) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'))
        if (parsed?.version !== 1 || !parsed.features || !parsed.startedAt) {
          throw new Error('统计文件格式有误')
        }
        state = parsed
      } catch (e) {
        if (e.code !== 'ENOENT') {
          throw e
        }
        state = empty()
        schedule()
      }
    }
    const today = clock()
    if (prunedDay !== day(today)) {
      prunedDay = day(today)
      today.setDate(today.getDate() - 364)
      const cutoff = day(today)
      for (const feature of Object.values(state.features)) {
        for (const date of Object.keys(feature.daily)) {
          if (date < cutoff) {
            delete feature.daily[date]
            schedule()
          }
        }
      }
    }
    return state
  }
  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (state) {
      mkdirSync(directory, { recursive: true })
      writeAtomically(file, JSON.stringify(state), 0o600)
    }
  }
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        flush()
      } catch {
        /* 统计失败不影响业务 */
      }
    }, 2000)
  }
  return {
    get: load,
    flush,
    reset() {
      const previous = state
      state = empty()
      try {
        flush()
      } catch (e) {
        state = previous
        throw e
      }
      return state
    },
    track({ featureId, source, count = 1 }) {
      if (!catalog.get(featureId)?.includes(source) || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('无效的功能统计参数')
      }
      const data = load(),
        now = clock(),
        stamp = now.toISOString()
      const row = (data.features[featureId] ??= {
        total: 0,
        firstUsedAt: stamp,
        lastUsedAt: stamp,
        bySource: {},
        lastBySource: {},
        daily: {}
      })
      row.total += count
      row.lastUsedAt = stamp
      const bucket = (row.daily[day(now)] ??= { bySource: {}, lastBySource: {} })
      for (const b of [row, bucket]) {
        b.bySource[source] = (b.bySource[source] ?? 0) + count
        b.lastBySource[source] = stamp
      }
      schedule()
    }
  }
}
