import { useContext } from 'react'
import { WorkSlots } from './WorkFirstShell'
import { useDisplayedWorkspace } from './workspace-presentation'

export function WorkSessionMenuSlot({ worktreeId }: { worktreeId: string }) {
  const slots = useContext(WorkSlots)
  const displayed = useDisplayedWorkspace()
  return slots && displayed === worktreeId ? (
    <div ref={slots.setMenu} className="titlebar-no-drag flex shrink-0 items-center pr-1" />
  ) : null
}
