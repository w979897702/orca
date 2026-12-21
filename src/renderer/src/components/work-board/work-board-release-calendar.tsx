import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
  useEffect,
  useRef,
  useState
} from 'react'
import { Badge } from '@/components/ui/badge'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  isUnavailableEmptyCalendar,
  compareReleaseVersions,
  workVersionOptions,
  workVersionLabel,
  releaseEventVersionLabel,
  releaseCalendarDay,
  releaseCountdown,
  type ReleaseCalendarState,
  type ReleaseVersionEntry,
  type ReleaseMilestone
} from '../../../../shared/work-items/release-calendar'
import {
  boardVersions as groupBoardVersions,
  emptyBoardVersion
} from '../../../../shared/work-items/release-readiness'
import { boardRpc, type Item } from './work-board-rpc'

const ReleaseEnabled = createContext(true)
export function useReleaseEnabled() {
  return useContext(ReleaseEnabled)
}

export const WorkVersions = createContext<ReleaseVersionEntry[]>([])
export function useWorkVersionLabel(group: string | null) {
  const versions = useContext(WorkVersions)
  return useReleaseEnabled() ? workVersionLabel(group, versions) : null
}
export function VersionScope({
  enabled,
  items,
  calendar,
  children
}: {
  enabled: boolean
  items: Item[]
  calendar?: ReleaseCalendarState
  children: ReactNode
}) {
  const choices = useMemo(
    () =>
      enabled
        ? workVersionOptions(
            items.map((i) => i.groupName),
            calendar?.versions ?? []
          )
        : [],
    [enabled, items, calendar?.versions]
  )
  return (
    <ReleaseEnabled.Provider value={enabled}>
      <WorkVersions.Provider value={choices}>{children}</WorkVersions.Provider>
    </ReleaseEnabled.Provider>
  )
}

export function boardVersions(items: Item[], calendar?: ReleaseCalendarState) {
  const rows = groupBoardVersions(items, calendar?.versions ?? [])
  const known = new Set(rows.map((row) => row.version))
  for (const event of calendar?.events ?? []) {
    if (event.version && !known.has(event.version)) {
      const label = releaseEventVersionLabel(event.title)
      if (!label || label.replaceAll('.', '') !== event.version) {
        continue
      }
      known.add(event.version)
      rows.push(emptyBoardVersion<Item>(event.version, label))
    }
  }
  return rows.sort(compareReleaseVersions)
}

export function useReleaseCalendar(active: boolean) {
  const [state, setState] = useState<ReleaseCalendarState>()
  const [error, setError] = useState('')
  const revision = useRef(0)
  useEffect(() => {
    if (!active) {
      return
    }
    let disposed = false
    async function refresh() {
      const seq = ++revision.current
      try {
        const cache = await boardRpc('calendar.get')
        if (disposed || seq !== revision.current) {
          return
        }
        setState(cache)
        setError('')
        if (isUnavailableEmptyCalendar(cache)) {
          return
        }
        if (!cache.lastAttemptedAt || Date.now() - Date.parse(cache.lastAttemptedAt) >= 3_600_000) {
          const synced = await boardRpc('calendar.sync', {})
          if (!disposed && seq === revision.current) {
            setState(synced)
          }
        }
      } catch (cause) {
        if (!disposed && seq === revision.current) {
          setError(String(cause))
        }
      }
    }
    void refresh()
    const stop = installWindowVisibilityInterval({
      run: refresh,
      intervalMs: 60000,
      slowWhileUnfocused: true
    })
    return () => {
      disposed = true
      stop()
    }
  }, [active])
  function updated(next: ReleaseCalendarState) {
    revision.current++
    setState(next)
    setError('')
  }
  return { state: active ? state : undefined, error, updated }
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
