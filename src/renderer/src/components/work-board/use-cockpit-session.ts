import { locateWork, type WorkLocation } from '@/work-first/work-tab-memory'
import type { SessionFocusRequest } from '@/work-first/work-navigation'
import type { useState } from 'react'
import { useCallback, useLayoutEffect, useEffectEvent, useReducer } from 'react'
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

export type { SessionFocusRequest }

type Keys = Record<string, string | undefined>

export function useCockpitSession(
  active: boolean,
  items: Item[],
  selected: Item | undefined,
  [request, setRequest]: ReturnType<typeof useState<SessionFocusRequest | undefined>>,
  open: (id: string) => void
) {
  const selectedId = selected?.id
  const coordinator = selected?.orcaCoordinator
  useLayoutEffect(() => {
    if (request && (!active || request.workId !== selectedId)) {
      setRequest(undefined)
    }
  }, [active, request, selectedId, setRequest])
  const consumeFocus = useCallback(
    (handled: SessionFocusRequest) => {
      setRequest((pending) => (pending === handled ? undefined : pending))
    },
    [setRequest]
  )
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
  function focusSession(
    workId: string,
    key: string,
    target?: WorkBoardSession,
    location?: WorkLocation
  ) {
    const linked =
      target ??
      items.find((row) => row.id === workId)?.orcaSessions?.find((s) => workSessionKey(s) === key)
    updateDismissedSessions(workId, { [key]: null })
    setRequest({
      workId,
      key,
      target: linked,
      location: location ?? (linked && locateWork(workId, linked.worktreeId))
    })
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
    focusSession(owner.id, workSessionKey(target), { ...target, title: owner.title })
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
    const target = selected.orcaSessions?.find((s) => workSessionKey(s) === key)
    setRequest(
      key
        ? {
            workId: selected.id,
            key,
            target,
            location: target && locateWork(selected.id, target.worktreeId)
          }
        : undefined
    )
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
    (request?.location || request?.target || (session && request?.key === workSessionKey(session)))
      ? request
      : undefined
  return {
    focusLocation: (location: WorkLocation) => setRequest({ workId: location.workId, location }),
    focusRequest,
    consumeFocus,
    session,
    selectSession,
    focusSession
  }
}
