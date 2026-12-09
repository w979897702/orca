import { useCallback, useEffect, useRef, useState } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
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
  useEffect(() => {
    if (!active) {
      return
    }
    void refresh()
    return installWindowVisibilityInterval({
      run: refresh,
      intervalMs: 15000,
      slowWhileUnfocused: true
    })
  }, [active, refresh])
  return { data, error, refresh }
}
