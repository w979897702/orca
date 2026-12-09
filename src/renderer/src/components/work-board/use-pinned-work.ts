import { useCallback, useEffect, useState } from 'react'
import { placePinnedWork } from './work-board-command-items'
import type { Item } from './work-board-rpc'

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
  const [pinnedIds, setPinnedIds] = useState(readPinnedIds)
  useEffect(() => {
    localStorage.setItem(pinnedWorkKey, JSON.stringify(pinnedIds))
  }, [pinnedIds])
  const prunePins = useCallback((items: Item[]) => {
    const existing = new Set(items.map((item) => item.id))
    setPinnedIds((ids) =>
      ids.every((id) => existing.has(id)) ? ids : ids.filter((id) => existing.has(id))
    )
  }, [])
  const placePin = (id: string, anchor: string | null, after: boolean) =>
    setPinnedIds((ids) => placePinnedWork(ids, id, anchor, after))
  const removePin = (id: string) => setPinnedIds((ids) => ids.filter((other) => other !== id))
  return { pinnedIds, prunePins, placePin, removePin }
}
