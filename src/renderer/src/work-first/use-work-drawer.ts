import { useWorkShell } from './WorkFirstShell'
import { useState } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  mainTrackStages,
  currentWorkStage,
  nextWorkStage,
  type WorkflowStageId
} from '../../../shared/work-items/workflow-stages'
import type { Item } from '@/components/work-board/work-board-rpc'

export function useWorkDrawer(item: Item, startFirst: boolean) {
  const details = useAppStoreKey('workDrawerOpen')
  const section = useAppStoreKey('workDrawerSection')
  const { taskView, setTaskView } = useWorkShell()
  const tab = startFirst ? 'stages' : taskView?.workId === item.id ? taskView.tab : 'overview'
  function setTab(next: string) {
    setTaskView({ workId: item.id, tab: next })
  }
  const [previous, save] = useState<{
    workDrawerOpen: boolean
    workDrawerSection: 'task' | 'code'
    tab: string
  }>()
  const [target, request] = useState<{ workId: string; stage: WorkflowStageId }>()
  const stages = mainTrackStages(item.workflowPreset, item.workflowStages)
  const stage =
    currentWorkStage(item) ?? nextWorkStage(item, stages)?.next ?? stages.at(-1) ?? stages[0]
  const showing = details && section === 'task' && tab === 'stages'
  function setDetails(open: boolean) {
    useAppStore.setState(
      open ? { workDrawerOpen: true, workDrawerSection: 'task' } : { workDrawerOpen: false }
    )
  }
  function showDetails(next: string) {
    setTab(next)
    setDetails(true)
  }
  function showStage(id: WorkflowStageId) {
    if (!showing) {
      save({ workDrawerOpen: details, workDrawerSection: section, tab })
    }
    request({ workId: item.id, stage: id })
    showDetails('stages')
  }
  function toggleStage() {
    if (item.directDirectory) {
      showDetails('environment')
      return
    }
    if (showing && !previous) {
      setDetails(false)
      return
    }
    if (showing && previous) {
      const { tab: old, ...prefs } = previous
      useAppStore.setState(prefs)
      setTab(old)
      save(undefined)
      request(undefined)
    } else {
      showStage(stage)
    }
  }
  function consumeStage() {
    request(undefined)
  }
  function toggleDetails() {
    useAppStore.setState({ workDrawerOpen: !details })
  }
  return {
    details,
    setDetails,
    showDetails,
    toggleDetails,
    toggleStage,
    stage,
    showStage,
    target,
    consumeStage,
    tab,
    setTab
  }
}
