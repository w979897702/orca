import { useCallback, useLayoutEffect, useEffectEvent, useReducer, useState } from 'react'
import { useAppStore } from '@/store'
import {
  registerWorkBoardNavigation,
  type SessionTarget
} from '@/lib/agent-session/open/work-board-session-navigation'
import {
  workSessionKey,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'
import { updateDismissedSessions, useSelectedWorkSession } from './work-board-dismissed-sessions'
import type { Item } from './work-board-rpc'

export type SessionFocusRequest = { workId: string; key: string; target?: WorkBoardSession }

type Keys = Record<string, string | undefined>

export function useCockpitSession(
  active: boolean,
  items: Item[],
  selected: Item | undefined,
  open: (id: string) => void
) {
  const [request, setRequest] = useState<SessionFocusRequest>()
  const selectedId = selected?.id
  const coordinator = selected?.orcaCoordinator
  useLayoutEffect(() => {
    if (request && (!active || request.workId !== selectedId)) {
      setRequest(undefined)
    }
  }, [active, request, selectedId])
  const consumeFocus = useCallback((handled: SessionFocusRequest) => {
    setRequest((pending) => (pending === handled ? undefined : pending))
  }, [])
  const [keys, selectKey] = useReducer(
    (previous: Keys, change: Keys) => ({ ...previous, ...change }),
    {}
  )
  const selection = useSelectedWorkSession(selected, selected && keys[selected.id])
  useLayoutEffect(() => {
    if (selectedId && selection.selectedDismissed) {
      selectKey({ [selectedId]: coordinator })
    }
  }, [selectedId, selection.selectedDismissed, coordinator])
  function focusSession(workId: string, key: string, target?: WorkBoardSession) {
    updateDismissedSessions(workId, { [key]: null })
    setRequest({ workId, key, target })
    open(workId)
    selectKey({ [workId]: key })
  }
  const navigate = useEffectEvent((target: SessionTarget) => {
    if (useAppStore.getState().activeView !== 'work-board') {
      return false
    }
    const owns = (row: Item) =>
      row.orcaSessions?.some(
        (s) =>
          s.worktreeId === target.worktreeId &&
          s.kind === target.kind &&
          s.sessionId === target.sessionId
      )
    const owner = selected && owns(selected) ? selected : items.find(owns)
    if (!owner) {
      return false
    }
    focusSession(owner.id, workSessionKey(target))
    return true
  })
  useLayoutEffect(
    () => (active ? registerWorkBoardNavigation((target) => navigate(target)) : undefined),
    [active]
  )
  function selectSession(key?: string, focusChat?: boolean) {
    if (!selected) {
      return
    }
    setRequest(key ? { workId: selected.id, key } : undefined)
    selection.restore(key)
    if (focusChat) {
      open(selected.id)
    }
    selectKey({ [selected.id]: key })
  }
  const { session } = selection
  const focusRequest =
    active &&
    request?.workId === selectedId &&
    (request?.target || (session && request?.key === workSessionKey(session)))
      ? request
      : undefined
  return { focusRequest, consumeFocus, session, selectSession, focusSession }
}
