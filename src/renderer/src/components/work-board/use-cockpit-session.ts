import { useLayoutEffect, useEffectEvent, useState } from 'react'
import { useAppStore } from '@/store'
import {
  registerWorkBoardNavigation,
  type SessionTarget
} from '@/lib/agent-session/open/work-board-session-navigation'
import { workSessionKey } from '../../../../shared/work-items/work-board-session'
import { updateDismissedSessions, useSelectedWorkSession } from './work-board-dismissed-sessions'
import type { Item } from './work-board-rpc'

type Keys = Record<string, string | undefined>

export function useCockpitSession(
  active: boolean,
  items: Item[],
  selected: Item | undefined,
  open: (id: string) => void
) {
  const [selectionRevision, bumpSelection] = useState(0)
  const [keys, setKeys] = useState<Keys>({})
  const selection = useSelectedWorkSession(selected, selected && keys[selected.id])
  if (selected && selection.selectedDismissed) {
    setKeys((previous) => ({ ...previous, [selected.id]: selected.orcaCoordinator }))
  }
  function focusSession(workId: string, key: string) {
    updateDismissedSessions(workId, { [key]: null })
    bumpSelection((n) => n + 1)
    open(workId)
    setKeys((previous) => ({ ...previous, [workId]: key }))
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
    bumpSelection((n) => n + 1)
    selection.restore(key)
    if (focusChat) {
      open(selected.id)
    }
    setKeys((previous) => ({ ...previous, [selected.id]: key }))
  }
  return { selectionRevision, session: selection.session, selectSession, focusSession }
}
