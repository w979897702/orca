import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  compareReleaseVersions,
  normalizeVersionKey,
  releaseCalendarDay,
  releaseCountdown,
  type ReleaseCalendarState,
  type ReleaseVersionEntry,
  type ReleaseMilestone
} from '../../../../shared/work-items/release-calendar'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { boardRpc, type Item } from './work-board-rpc'

export function useReleaseCalendar(active: boolean) {
  const [state, setState] = useState<ReleaseCalendarState>()
  const [error, setError] = useState('')
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++revision.current
    try {
      const cache = await boardRpc('calendar.get')
      if (seq !== revision.current) {
        return
      }
      setState(cache)
      setError('')
      if (!cache.lastAttemptedAt || Date.now() - Date.parse(cache.lastAttemptedAt) >= 3_600_000) {
        const synced = await boardRpc('calendar.sync', {})
        if (seq === revision.current) {
          setState(synced)
        }
      }
    } catch (cause) {
      if (seq === revision.current) {
        setError(String(cause))
      }
    }
  }, [])
  useEffect(() => {
    if (!active) {
      return
    }
    void refresh()
    const stop = installWindowVisibilityInterval({
      run: refresh,
      intervalMs: 60000,
      slowWhileUnfocused: true
    })
    return stop
  }, [active, refresh])
  function updated(next: ReleaseCalendarState) {
    revision.current++
    setState(next)
    setError('')
  }
  return { state, error, updated }
}

export function milestoneLabels(t: Translate): Record<ReleaseMilestone, string> {
  return {
    qa: t('workBoard.calendar.qa', 'QA'),
    freeze: t('workBoard.calendar.freeze', 'Code freeze'),
    release: t('workBoard.calendar.release', 'Release')
  }
}

export function countdownLabel(t: Translate, countdown: ReturnType<typeof releaseCountdown>) {
  if (!countdown) {
    return ''
  }
  if (countdown.urgency === 'released') {
    return t('workBoard.calendar.released', 'Released')
  }
  const milestone = milestoneLabels(t)[countdown.milestone]
  if (countdown.days === 0) {
    return t('workBoard.calendar.today', '{{milestone}} today', { milestone })
  }
  if (countdown.days === 1) {
    return t('workBoard.calendar.tomorrow', '{{milestone}} tomorrow', { milestone })
  }
  return t('workBoard.calendar.inDays', '{{milestone}} in {{days}} days', {
    milestone,
    days: countdown.days
  })
}

export function CountdownBadge({ entry }: { entry?: ReleaseVersionEntry }) {
  const t = useTranslate()
  const countdown = entry && releaseCountdown(entry, releaseCalendarDay())
  return countdown ? (
    <Badge
      variant={countdown.urgency === 'urgent' ? 'warning' : 'compactMuted'}
      className="shrink-0"
    >
      {countdownLabel(t, countdown)}
    </Badge>
  ) : null
}

type BoardVersion = {
  version: string
  label: string
  entry?: ReleaseVersionEntry
  total: number
  done: number
  decisions: number
  activeWork: boolean
}
export function boardVersions(items: Item[], calendar: ReleaseVersionEntry[]) {
  const versions = new Map<string, BoardVersion>(
    calendar.map((entry) => [
      entry.version,
      {
        version: entry.version,
        label: entry.label,
        entry,
        total: 0,
        done: 0,
        activeWork: false,
        decisions: 0
      }
    ])
  )
  for (const item of items) {
    const version = normalizeVersionKey(item.groupName ?? '')
    if (!version) {
      continue
    }
    const row = versions.get(version) ?? {
      version,
      label: item.groupName!,
      entry: undefined,
      total: 0,
      done: 0,
      activeWork: false,
      decisions: 0
    }
    if (!row.total || item.groupName === version) {
      row.label = item.groupName!
    }
    row.total++
    row.activeWork ||= !['done', 'canceled'].includes(item.display?.status ?? item.status)
    if ((item.display?.status ?? item.status) === 'done') {
      row.done++
    }
    if (needsWorkDecision(item)) {
      row.decisions++
    }
    versions.set(version, row)
  }
  return [...versions.values()].sort(compareReleaseVersions)
}
