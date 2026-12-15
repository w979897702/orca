import { useState, useEffect } from 'react'
import { isHistory, type MobileWorkBoardProps } from './work-board-model'
export function useBoardPage({
  items: allItems,
  history,
  query,
  version,
  selectedItemId,
  onPage,
  disconnected
}: Pick<MobileWorkBoardProps, 'items' | 'selectedItemId' | 'onPage' | 'disconnected'> & {
  history: boolean
  query: string
  version: string | null
}) {
  const [page, setPage] = useState<{ version: string | null; limit: number }>()
  const limit = page?.version === version ? page.limit : 50
  const search = !!query.trim()
  const selected = allItems.find((i) => i.id === selectedItemId)
  const target = selected && isHistory(selected) ? selected.id : undefined
  const selectedItem = selected?.summaryOnly && !disconnected ? null : (selected ?? null)
  useEffect(() => {
    onPage?.({ historyLimit: history ? limit : 0, version, search, target })
  }, [history, limit, version, search, target, onPage])
  return { selectedItem, loadMore: () => setPage({ version, limit: limit + 50 }) }
}
