import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { useDocWatchSentinel } from './work-board-sentinels'
import { useCallback, useEffect, useRef, useState } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { shallow } from '@/store/shallow'
import { useAppStore } from '@/store'
import { loadBoard } from './work-board-rpc'
export type BoardData = Awaited<ReturnType<typeof loadBoard>>
export function useWorkBoardData(
  active: boolean,
  receivePins: (ids: string[], revision: number) => void,
  pinRevision: () => number
) {
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++revision.current
    const pinsAtStart = pinRevision()
    try {
      const next = await loadBoard()
      if (revision.current === seq) {
        receivePins(next.snapshot.pinnedWorkIds, pinsAtStart)
        setData(next)
        setError(next.sourceError)
      }
    } catch (e) {
      if (revision.current === seq) {
        setError(String(e))
      }
    }
  }, [receivePins, pinRevision])
  useEffect(() => (active ? subscribeBoardRefresh(refresh) : undefined), [active, refresh])
  const docError = useDocWatchSentinel(active, refresh)
  return { data, error: error || docError, refresh }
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
          previous?.state !== current?.state ||
          previous?.workingMode !== current?.workingMode ||
          previous?.subagentObservation !== current?.subagentObservation ||
          !!previous?.restoredUnconfirmed !== !!current?.restoredUnconfirmed
      )
    ) {
      schedule(250)
    }
  })
  const stopUnread = useAppStore.subscribeKeys(
    ['unreadAgentCompletionPanes'],
    (state, previous) => {
      if (!shallow(state.unreadAgentCompletionPanes, previous.unreadAgentCompletionPanes)) {
        schedule(250)
      }
    }
  )
  let disposed = false
  let stopResources: (() => void) | undefined
  const onError = (error: unknown) => console.warn('[work-board] 资料刷新订阅失败', error)
  void subscribeRuntimeRpc({ kind: 'local' }, 'workBoard.resource.subscribe', null, {
    onEvent: immediately,
    onError,
    onClose: immediately
  }).then((subscription) => {
    if (disposed) {
      subscription.unsubscribe()
    } else {
      stopResources = subscription.unsubscribe
    }
  }, onError)
  immediately()
  window.addEventListener('focus', immediately)
  const stopPolling = installWindowVisibilityInterval({
    run: immediately,
    intervalMs: 15000,
    slowWhileUnfocused: true
  })
  return () => {
    disposed = true
    stopResources?.()
    stopPolling()
    stopStatuses()
    stopUnread()
    window.removeEventListener('focus', immediately)
    clearTimeout(timer)
  }
}
