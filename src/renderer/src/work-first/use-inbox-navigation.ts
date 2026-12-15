import { useLayoutEffect, useEffectEvent } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useCockpitShortcuts } from '@/components/work-board/use-cockpit-shortcuts'
import { trackBoardUsage } from '@/components/work-board/work-board-rpc'
import { adjacentCommandItem } from '@/components/work-board/work-board-command-items'
import type { useCommandBoard } from '@/components/work-board/use-command-board'
import type { useBoardNavigation } from '@/components/work-board/use-work-board-workspace'
export function useInboxNavigation(
  command: ReturnType<typeof useCommandBoard>,
  navigation: ReturnType<typeof useBoardNavigation>,
  {
    active,
    cockpit,
    loaded,
    setBriefOpen,
    setReleaseOpen,
    setListCollapsed,
    showList,
    setFocusedChatWorkId,
    search,
    detailsRef,
    setIntake
  }: {
    active: boolean
    cockpit: boolean
    loaded: boolean
    setBriefOpen: (v: boolean) => void
    setReleaseOpen: (v: boolean) => void
    setListCollapsed: (v: boolean) => void
    showList: () => void
    setFocusedChatWorkId: (id?: string) => void
    search: () => void
    detailsRef: React.RefObject<HTMLButtonElement | null>
    setIntake: (v: boolean) => void
  }
) {
  const { items, item, visible } = command
  const { select, selectedId } = navigation
  const { groups } = command
  const { setHistory, decisionsOnly } = navigation
  function openFromBoard(workId: string) {
    const target = items.find((row) => row.id === workId)
    if (target && ['done', 'canceled'].includes(target.display?.status ?? target.status)) {
      setHistory(true)
    }
    if (
      !target ||
      (!visible.includes(target) &&
        !groups.pinned.includes(target) &&
        (decisionsOnly || !groups.history.includes(target)))
    ) {
      navigation.resetFilters(null)
    }
    select(workId)
    showList()
  }
  const jumpId = useAppStoreKey('pendingWorkBoardId')
  const jump = useEffectEvent((id: string) => {
    setBriefOpen(false)
    setReleaseOpen(false)
    setListCollapsed(false)
    openFromBoard(id)
    useAppStore.setState({ pendingWorkBoardId: undefined })
  })
  useLayoutEffect(() => {
    if (active && jumpId && items.some((row) => row.id === jumpId)) {
      jump(jumpId)
    } else if (
      cockpit &&
      loaded &&
      item?.id !== selectedId &&
      !visible.some((i) => i.id === selectedId && i.summaryOnly)
    ) {
      select(item?.id)
    }
  }, [active, jumpId, items, visible, cockpit, loaded, item?.id, selectedId, select])
  function move(step: number, fromId?: string) {
    const target = adjacentCommandItem(visible, fromId ?? item?.id, step)
    if (!target) {
      return
    }
    setFocusedChatWorkId(undefined)
    select(target.id)
    return target.id
  }
  const { otherDecisions, next } = command
  function nextDecision() {
    openFromBoard(next.id)
  }
  useCockpitShortcuts(cockpit && loaded, move, {
    Slash: search,
    KeyJ:
      otherDecisions > 0
        ? () => {
            trackBoardUsage('next', 'hotkey')
            nextDecision()
          }
        : undefined,
    KeyD: item ? () => detailsRef.current?.click() : undefined,
    KeyN: () => {
      trackBoardUsage('intake', 'hotkey')
      setIntake(true)
    }
  })
  return { move, nextDecision, otherDecisions, openFromBoard }
}
