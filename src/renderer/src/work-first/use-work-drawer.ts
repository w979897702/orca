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
  const { taskView, setTaskView } = useWorkShell()
  const requested = startFirst ? 'stages' : taskView?.workId === item.id ? taskView.tab : 'overview'
  const tab =
    item.directDirectory && (requested === 'stages' || requested === 'delivery')
      ? 'overview'
      : requested
  function setTab(next: string) {
    setTaskView({ workId: item.id, tab: next })
  }
  const [target, request] = useState<{ workId: string; stage: WorkflowStageId }>()
  const stages = mainTrackStages(item.workflowPreset, item.workflowStages)
  const stage =
    currentWorkStage(item) ?? nextWorkStage(item, stages)?.next ?? stages.at(-1) ?? stages[0]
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
    request({ workId: item.id, stage: id })
    showDetails('stages')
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
    stage,
    showStage,
    target,
    consumeStage,
    tab,
    setTab
  }
}
