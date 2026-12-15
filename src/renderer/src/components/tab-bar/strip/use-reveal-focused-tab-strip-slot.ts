import { useCallback, useLayoutEffect, useRef, type MutableRefObject, type RefObject } from 'react'
import {
  isTabStripPointerGestureActive,
  isTabStripPointerGestureRevealOnRelease,
  onTabStripPointerGestureRelease
} from './tab-strip-pointer-gesture'
import { findTabStripSlot, revealTabStripSlot } from './tab-strip-slot-geometry'
import { isTabStripScrolledToEnd } from './tab-strip-scroll-controls'

export function useRevealFocusedTabStripSlot({
  activeDockSlotId,
  activeVisibleTabId,
  isFocused,
  tabStripRef,
  tabClosedThisCommitRef,
  tabCloseGenerationRef,
  stickToEndRef,
  recordScrollAnchor,
  updateTabStripOverflowState
}: {
  activeDockSlotId: string | null
  activeVisibleTabId: string | null
  isFocused: boolean | undefined
  tabStripRef: RefObject<HTMLDivElement | null>
  tabClosedThisCommitRef: MutableRefObject<boolean>
  tabCloseGenerationRef: MutableRefObject<number>
  stickToEndRef: MutableRefObject<boolean>
  recordScrollAnchor: () => void
  updateTabStripOverflowState: () => void
}): void {
  const activeDockSlotIdRef = useRef(activeDockSlotId)
  const activeVisibleTabIdRef = useRef(activeVisibleTabId)
  const isFocusedRef = useRef(isFocused)
  const previousFocusRef = useRef(isFocused)

  useLayoutEffect(() => {
    activeDockSlotIdRef.current = activeDockSlotId
    activeVisibleTabIdRef.current = activeVisibleTabId
    isFocusedRef.current = isFocused
  }, [activeDockSlotId, activeVisibleTabId, isFocused])

  const revealFocusedSlot = useCallback(() => {
    const strip = tabStripRef.current
    const activeSlotId = activeDockSlotIdRef.current ?? activeVisibleTabIdRef.current
    if (!strip || !activeSlotId) {
      recordScrollAnchor()
      return true
    }
    const activeSlot = findTabStripSlot(strip, activeSlotId)
    if (!strip.clientWidth || !activeSlot) {
      return false
    }
    revealTabStripSlot(strip, activeSlot)
    stickToEndRef.current = isTabStripScrolledToEnd(strip)
    requestAnimationFrame(updateTabStripOverflowState)
    recordScrollAnchor()
    return true
  }, [recordScrollAnchor, stickToEndRef, tabStripRef, updateTabStripOverflowState])

  useLayoutEffect(() => {
    const strip = tabStripRef.current
    if (!strip) {
      return undefined
    }
    const focusChanged = previousFocusRef.current !== isFocused
    previousFocusRef.current = isFocused
    if (focusChanged && !isFocused) {
      recordScrollAnchor()
      return undefined
    }
    let frame: number | undefined
    const reveal = () => {
      if (!revealFocusedSlot()) {
        // 刚切入的工作区可能还没有宽度或可见标签。
        frame = requestAnimationFrame(() => {
          if (!isTabStripPointerGestureActive() && !revealFocusedSlot()) {
            recordScrollAnchor()
          }
        })
      }
    }
    const cancel = () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame)
      }
    }
    if (isTabStripPointerGestureActive()) {
      requestAnimationFrame(updateTabStripOverflowState)
      recordScrollAnchor()
      if (!isTabStripPointerGestureRevealOnRelease()) {
        return undefined
      }
      if (tabClosedThisCommitRef.current) {
        return undefined
      }
      let removeReleaseListener = (): void => {}
      const closeGeneration = tabCloseGenerationRef.current
      removeReleaseListener = onTabStripPointerGestureRelease(() => {
        removeReleaseListener()
        frame = requestAnimationFrame(() => {
          if (isFocusedRef.current && closeGeneration === tabCloseGenerationRef.current) {
            reveal()
          }
        })
      })
      return () => {
        removeReleaseListener()
        cancel()
      }
    }
    if (tabClosedThisCommitRef.current) {
      requestAnimationFrame(updateTabStripOverflowState)
      recordScrollAnchor()
      return undefined
    }
    reveal()
    return cancel
  }, [
    activeDockSlotId,
    activeVisibleTabId,
    isFocused,
    recordScrollAnchor,
    revealFocusedSlot,
    tabClosedThisCommitRef,
    tabCloseGenerationRef,
    tabStripRef,
    updateTabStripOverflowState
  ])
}
