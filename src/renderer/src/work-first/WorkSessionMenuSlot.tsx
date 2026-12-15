import { useContext } from 'react'
import { WorkSlots } from './WorkFirstShell'
import { useDisplayedWorkspace } from './workspace-presentation'

export function WorkSessionMenuSlot({ worktreeId }: { worktreeId: string }) {
  const setMenu = useContext(WorkSlots)?.setMenu
  const displayed = useDisplayedWorkspace()
  return setMenu && displayed === worktreeId ? (
    <div ref={setMenu} className="titlebar-no-drag flex shrink-0 items-center pr-1" />
  ) : null
}
