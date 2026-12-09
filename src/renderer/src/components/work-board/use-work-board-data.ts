import { useCallback, useEffect, useRef, useState } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { shallow } from 'zustand/shallow'
import { useAppStore } from '@/store'
import { loadBoard, type Item } from './work-board-rpc'
export type BoardData = Awaited<ReturnType<typeof loadBoard>>
export function useWorkBoardData(active: boolean, prunePins: (items: Item[]) => void) {
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++revision.current
    try {
      const next = await loadBoard()
      if (revision.current === seq) {
        prunePins(next.snapshot.items)
        setData(next)
        setError('')
      }
    } catch (e) {
      if (revision.current === seq) {
        setError(String(e))
      }
    }
  }, [prunePins])
  useEffect(() => (active ? subscribeBoardRefresh(refresh) : undefined), [active, refresh])
  return { data, error, refresh }
}

function subscribeBoardRefresh(refresh: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = (delay: number) => {
    clearTimeout(timer)
    timer = setTimeout(refresh, delay)
  }
  const immediately = () => schedule(0)
  const stopStatuses = useAppStore.getState().subscribeAgentStatusChanges((changes) => {
    if (
      changes.some(
        ({ previous, current }) =>
          (previous?.mainAgent?.state ?? previous?.state) !==
            (current?.mainAgent?.state ?? current?.state) ||
          !!previous?.restoredUnconfirmed !== !!current?.restoredUnconfirmed
      )
    ) {
      schedule(250)
    }
  })
  const stopUnread = useAppStore.subscribe((state, previous) => {
    if (!shallow(state.unreadAgentCompletionPanes, previous.unreadAgentCompletionPanes)) {
      schedule(250)
    }
  })
  immediately()
  window.addEventListener('focus', immediately)
  const stopPolling = installWindowVisibilityInterval({
    run: immediately,
    intervalMs: 15000,
    slowWhileUnfocused: true
  })
  return () => {
    stopPolling()
    stopStatuses()
    stopUnread()
    window.removeEventListener('focus', immediately)
    clearTimeout(timer)
  }
}
