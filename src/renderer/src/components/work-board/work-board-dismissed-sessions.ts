import { sessionIsRunning, type SessionActivity } from './work-board-session-visibility'
import type { Item } from './work-board-rpc'
import { workSessionKey } from './work-board-session'
import { useEffect, useMemo, useSyncExternalStore } from 'react'

const changeEvent = 'workBoard.dismissedSessions'
const storageKey = (workId: string) => `${changeEvent}.${workId}`
type Dismissals = Record<string, number>

function parse(raw: string | null): Dismissals {
  try {
    const entries: unknown = JSON.parse(raw ?? '{}')
    if (entries && typeof entries === 'object' && !Array.isArray(entries)) {
      return Object.fromEntries(Object.entries(entries).filter(([, at]) => Number.isFinite(at)))
    }
  } catch {
    // 损坏的本地偏好不应阻止查看会话。
  }
  return {}
}

function subscribe(notify: () => void) {
  window.addEventListener(changeEvent, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(changeEvent, notify)
    window.removeEventListener('storage', notify)
  }
}

export function useDismissedSessions(workId?: string) {
  const raw = useSyncExternalStore(subscribe, () =>
    workId ? localStorage.getItem(storageKey(workId)) : null
  )
  return useMemo(() => parse(raw), [raw])
}

export function updateDismissedSessions(workId: string, changes: Record<string, number | null>) {
  const key = storageKey(workId)
  const entries = parse(localStorage.getItem(key))
  for (const [session, at] of Object.entries(changes)) {
    if (at === null) {
      delete entries[session]
    } else {
      entries[session] = at
    }
  }
  if (Object.keys(entries).length) {
    localStorage.setItem(key, JSON.stringify(entries))
  } else {
    localStorage.removeItem(key)
  }
  window.dispatchEvent(new Event(changeEvent))
}

export function useSelectedWorkSession(item?: Item, selected?: string) {
  const dismissed = useDismissedSessions(item?.id)
  const available = item?.orcaSessions?.filter((s) => !(workSessionKey(s) in dismissed))
  const session =
    available?.find((s) => workSessionKey(s) === selected) ??
    item?.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator) ??
    (item?.directDirectory
      ? (available?.find((s) => s.kind === 'chat') ?? available?.[0])
      : undefined)
  function restore(key?: string) {
    if (item && key && key in dismissed) {
      updateDismissedSessions(item.id, { [key]: null })
    }
  }
  return {
    session,
    restore,
    selectedDismissed: selected && selected !== item?.orcaCoordinator && selected in dismissed
  }
}

export function useRestoreRunningSessions(
  workId: string,
  dismissed: Dismissals,
  live: ReadonlyMap<string, SessionActivity>
) {
  useEffect(() => {
    const changes: Record<string, number | null> = {}
    for (const [key, at] of Object.entries(dismissed)) {
      const entry = live.get(key)
      if (!entry) {
        continue
      }
      if (sessionIsRunning(entry)) {
        if (!at || (entry.runningSince ?? 0) > at) {
          changes[key] = null
        }
      } else if (at && entry.updatedAt >= at) {
        changes[key] = 0
      }
    }
    if (Object.keys(changes).length) {
      updateDismissedSessions(workId, changes)
    }
  }, [workId, dismissed, live])
}
