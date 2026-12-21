import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { useDocWatchSentinel } from './work-board-sentinels'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { shallow } from '@/store/shallow'
import { useAppStore } from '@/store'
import { boardSettingsChanged, loadBoard } from './work-board-rpc'
export type BoardData = Awaited<ReturnType<typeof loadBoard>>
export function useWorkBoardData(
  active: boolean,
  {
    receivePins,
    pinRevision
  }: { receivePins: (ids: string[], revision: number) => void; pinRevision: () => number },
  {
    history,
    query,
    versionFilter,
    selectedId
  }: { history: boolean; query: string; versionFilter: string | null; selectedId?: string },
  directory: string | undefined,
  full: boolean
) {
  const [data, setData] = useState<BoardData>(),
    [error, setError] = useState('')
  const revision = useRef(0)
  const [page, setPage] = useState<{ version: string | null; limit: number }>()
  // 收起只隐藏列表，后续刷新仍保留已加载的历史页。
  useEffect(() => {
    if (history) {
      setPage((current) =>
        current?.version === versionFilter ? current : { version: versionFilter, limit: 50 }
      )
    }
  }, [history, versionFilter])
  const version = page?.version ?? null
  const historyLimit = page?.limit ?? 0
  const search = !!query.trim() || full
  const target = data?.snapshot.items.some(
    (i) => i.id === selectedId && ['done', 'canceled'].includes(i.status)
  )
    ? selectedId
    : undefined
  const read = useCallback(
    async (fresh = false) => {
      const seq = ++revision.current
      const pinsAtStart = pinRevision()
      try {
        const next = await loadBoard(
          { historyLimit, version, search, target, refresh: fresh },
          directory === 'workspaces'
        )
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
    },
    [receivePins, pinRevision, historyLimit, version, search, target, directory]
  )
  const readLatest = useLatestHandler(read)
  const refresh = useCallback(() => readLatest(true), [readLatest])
  useEffect(() => (active ? subscribeBoardRefresh(readLatest) : undefined), [active, readLatest])
  useEffect(() => {
    function changed(event: Event) {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'boolean') {
        return
      }
      const releaseManagementEnabled = event.detail
      revision.current++
      setData(
        (current) =>
          current && { ...current, settings: { ...current.settings, releaseManagementEnabled } }
      )
      if (active) {
        void refresh()
      }
    }
    window.addEventListener(boardSettingsChanged, changed)
    return () => window.removeEventListener(boardSettingsChanged, changed)
  }, [active, refresh])
  const previousRead = useRef(read)
  useEffect(() => {
    if (active && previousRead.current !== read) {
      void read()
    }
    previousRead.current = read
  }, [active, read])
  const docError = useDocWatchSentinel(active, refresh)
  return {
    data,
    more: () => setPage({ version, limit: historyLimit + 50 }),
    error: error || docError,
    refresh
  }
}

function subscribeBoardRefresh(refresh: (fresh?: boolean) => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = (delay: number, fresh = true) => {
    clearTimeout(timer)
    timer = setTimeout(() => void refresh(fresh), delay)
  }
  const immediately = () => schedule(0, false)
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
    onEvent: () => schedule(0),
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
