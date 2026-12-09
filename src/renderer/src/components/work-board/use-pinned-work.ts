import { useCallback, useRef, useState } from 'react'
import { placePinnedWork } from './work-board-command-items'
import { boardRpc } from './work-board-rpc'

const pinnedWorkKey = 'workBoard.pinnedWorkIds'
function readPinnedIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(pinnedWorkKey) ?? '[]')
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === 'string'))]
      : []
  } catch {
    return []
  }
}

export function usePinnedWork() {
  const [pinnedIds, setPinnedIds] = useState<string[]>([])
  const [pinError, setPinError] = useState('')
  const state = useRef<{
    ids: string[]
    confirmed: string[]
    revision: number
    pending: number
    queue: Promise<void>
  }>({
    ids: [],
    confirmed: [],
    revision: 0,
    pending: 0,
    queue: Promise.resolve()
  })
  const persist = useCallback((ids: string[]) => {
    const current = state.current
    current.ids = ids
    current.revision++
    current.pending++
    setPinnedIds(ids)
    current.queue = current.queue.then(async () => {
      try {
        const result = await boardRpc('pins.set', { ids })
        current.confirmed = result.pinnedWorkIds
        localStorage.removeItem(pinnedWorkKey)
        setPinError('')
      } catch (error) {
        setPinError(String(error))
      }
      if (--current.pending === 0) {
        current.ids = current.confirmed
        setPinnedIds(current.ids)
      }
    })
  }, [])
  const receivePins = useCallback(
    (ids: string[], revision: number) => {
      const current = state.current
      if (current.pending || revision !== current.revision) {
        return
      }
      current.confirmed = ids
      const legacy = readPinnedIds()
      if (!ids.length && legacy.length) {
        persist(legacy)
        return
      }
      localStorage.removeItem(pinnedWorkKey)
      current.ids = ids
      setPinnedIds(ids)
    },
    [persist]
  )
  const pinRevision = useCallback(() => (state.current.pending ? -1 : state.current.revision), [])
  const placePin = (id: string, anchor: string | null, after: boolean) =>
    persist(placePinnedWork(state.current.ids, id, anchor, after))
  const removePin = (id: string) => persist(state.current.ids.filter((other) => other !== id))
  return { pinnedIds, pinError, receivePins, pinRevision, placePin, removePin }
}

export function usePinnedCollapse() {
  const [pinnedCollapsed, setPinnedCollapsed] = useState(
    () => localStorage.getItem('workBoard.pinnedCollapsed') === 'true'
  )
  function togglePinned() {
    localStorage.setItem('workBoard.pinnedCollapsed', String(!pinnedCollapsed))
    setPinnedCollapsed(!pinnedCollapsed)
  }
  return { pinnedCollapsed, togglePinned }
}
