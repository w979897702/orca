import { useLayoutEffect, useEffectEvent } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useCockpitShortcuts } from '@/components/work-board/use-cockpit-shortcuts'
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
    openCreate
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
    openCreate: () => void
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
  function selectPinned(index: number) {
    const target = groups.pinned[index]
    if (!target) {
      return false
    }
    setFocusedChatWorkId(undefined)
    openFromBoard(target.id)
    return true
  }
  useCockpitShortcuts(active && loaded, cockpit, selectPinned, move, {
    Slash: search,
    KeyD: item ? () => detailsRef.current?.click() : undefined,
    KeyN: openCreate
  })
  function openFromBrief(workId: string, documents: boolean) {
    setBriefOpen(false)
    setListCollapsed(false)
    if (documents) {
      showList()
      command.openDocument(workId)
    } else {
      openFromBoard(workId)
    }
  }
  return { move, openFromBoard, openFromBrief }
}
