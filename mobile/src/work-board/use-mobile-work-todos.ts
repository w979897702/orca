import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { RpcParams } from '../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import { mobileWorkTodos } from '../../../src/shared/work-items/mobile-work-board'
import type { BoardRequestMethod, BoardChangeMethod } from './doc-watch-actions'

type TodoChange = RpcParams<'mobileRelay.workBoard.todos.change'>
export type WorkTodoActions = ReturnType<typeof useMobileWorkTodos>

export function useMobileWorkTodos(
  hostId: string,
  id: string | null,
  request: (method: BoardRequestMethod, input: unknown) => Promise<unknown>,
  change: (method: BoardChangeMethod, input: unknown) => Promise<unknown>
) {
  const cache = useQueryClient()
  const queryKey = ['work-board-todos', hostId, id]
  const query = useQuery({
    queryKey,
    enabled: !!id,
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: async () =>
      mobileWorkTodos.parse(await request('mobileRelay.workBoard.todos.list', { id }))
  })
  return {
    data: query.data,
    loading: query.isLoading,
    error: query.error?.message,
    retry: () => void query.refetch(),
    change: async (input: TodoChange) => {
      try {
        const result = mobileWorkTodos.parse(
          await change('mobileRelay.workBoard.todos.change', input)
        )
        await cache.cancelQueries({ queryKey })
        cache.setQueryData(queryKey, result)
      } catch (error) {
        await cache.invalidateQueries({ queryKey })
        throw error
      }
    }
  }
}
