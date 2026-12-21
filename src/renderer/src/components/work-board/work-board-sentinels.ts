import { useCallback, useEffect, useRef, useState } from 'react'
import {
  installWindowVisibilityInterval,
  isWindowVisible
} from '@/lib/window-activity/window-visibility-interval'
import { parseGitHubPrUrl, type WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import type { ReleaseScheduleState } from '../../../../shared/work-items/release-schedule'
import { boardRpc, type Item } from './work-board-rpc'

const prInterval = 60000
const scheduleInterval = 30 * 60000

export function usePrPoll(
  active: boolean,
  items: Item[] | undefined,
  prs: WorkPrStatuses | undefined,
  refresh: () => Promise<void>
) {
  const lastScan = useRef(0)
  const pending = useRef(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!active || !items || !prs || !isWindowVisible() || pending.current) {
      return
    }
    const urls = items
      .filter((item) => !['done', 'canceled'].includes(item.status))
      .flatMap((item) => item.deliverySummary?.prUrls ?? [])
      .flatMap((raw) => {
        const pr = parseGitHubPrUrl(raw)
        if (!pr) {
          return []
        }
        const status = prs[pr.url]
        return !status ||
          ((status.state !== 'MERGED' || status.error) &&
            Date.now() - Date.parse(status.lastAttemptedAt ?? status.fetchedAt ?? '1970-01-01') >=
              prInterval)
          ? [pr.url]
          : []
      })
    if (!urls.length && Date.now() - lastScan.current < 2 * prInterval) {
      return
    }
    lastScan.current = Date.now()
    pending.current = true
    void boardRpc('pr.refresh', { urls: [...new Set(urls)] })
      .then(async () => {
        setError('')
        await refresh()
      })
      .catch((cause) => setError(String(cause)))
      .finally(() => {
        pending.current = false
      })
  }, [active, items, prs, refresh])
  return error
}

export function useScheduleSentinel(active: boolean) {
  const [state, setState] = useState<ReleaseScheduleState>()
  const [error, setError] = useState('')
  const revision = useRef(0)
  const lastAttempt = useRef(0)
  function updated(next: ReleaseScheduleState) {
    revision.current++
    setState(next)
    setError('')
  }
  useEffect(() => {
    if (!active) {
      return
    }
    let disposed = false
    async function read(auto: boolean) {
      const seq = ++revision.current
      try {
        const cache = await boardRpc('schedule.get')
        if (disposed || seq !== revision.current) {
          return
        }
        setState(cache)
        setError('')
        if (
          !auto ||
          !isWindowVisible() ||
          !cache.sourceUrl ||
          ['missing_scope', 'forbidden', 'needs_auth'].includes(cache.health.status) ||
          Date.now() -
            Math.max(
              Date.parse(cache.lastAttemptedAt ?? cache.lastSyncedAt ?? '1970-01-01'),
              lastAttempt.current
            ) <
            scheduleInterval
        ) {
          return
        }
        lastAttempt.current = Date.now()
        const next = await boardRpc('schedule.sync', {})
        if (!disposed && seq === revision.current) {
          updated(next)
        }
      } catch (cause) {
        if (!disposed && seq === revision.current) {
          setError(String(cause))
        }
      }
    }
    if (!isWindowVisible()) {
      void read(false)
    }
    const stop = installWindowVisibilityInterval({
      run: () => void read(true),
      intervalMs: scheduleInterval
    })
    return () => {
      disposed = true
      stop()
    }
  }, [active])
  return { state: active ? state : undefined, updated, error }
}

export function useDocWatchSentinel(active: boolean, refresh: () => Promise<void>) {
  const [error, setError] = useState('')
  useEffect(() => {
    if (!active) {
      return
    }
    let stopped = false
    const stop = installWindowVisibilityInterval({
      intervalMs: 15 * 60000,
      run: () =>
        void boardRpc('docWatch.refresh', {})
          .then(async () => {
            if (!stopped) {
              setError('')
              await refresh()
            }
          })
          .catch((cause) => {
            if (!stopped) {
              setError(String(cause))
            }
          })
    })
    return () => {
      stopped = true
      stop()
    }
  }, [active, refresh])
  return error
}

export function useMyOpenPrsPoll(active: boolean, refresh: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const sync = useCallback(
    async (force: boolean) => {
      if (pending.current) {
        return
      }
      pending.current = true
      setBusy(true)
      try {
        await boardRpc('myOpenPrs.refresh', { force })
        setError('')
        await refresh()
      } catch (cause) {
        setError(String(cause))
      }
      pending.current = false
      setBusy(false)
    },
    [refresh]
  )
  useEffect(() => {
    if (!active) {
      return
    }
    return installWindowVisibilityInterval({ intervalMs: 120000, run: () => void sync(false) })
  }, [active, sync])
  return { busy, error, refresh: () => void sync(true) }
}
