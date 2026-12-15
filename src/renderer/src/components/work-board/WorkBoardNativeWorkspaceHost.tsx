import { useLayoutEffect, useMemo, useEffectEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useWorktreeGitCopyHostId } from '@/lib/workspace/ownership/worktree-git-copy'
import {
  isWorkspaceOwnedByThisWindow,
  useWindowOwnershipSnapshot
} from '@/lib/workspace/ownership/window-ownership-client'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { useDisplayedWorkspace } from '@/work-first/workspace-presentation'
import { WorkSessionMenu, type MenuProps } from '@/work-first/WorkSessionMenu'
import { createWorkNavigation, type SessionFocusRequest } from '@/work-first/work-navigation'
import type { WorkLocation } from '@/work-first/work-tab-memory'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'

export function WorkBoardNativeWorkspaceHost({
  worktreeId,
  session,
  focusRequest,
  consumeFocus,
  focusLocation,
  ...props
}: MenuProps & {
  worktreeId: string
  session?: WorkBoardSession
  focusRequest?: SessionFocusRequest
  consumeFocus: (request: SessionFocusRequest) => void
  focusLocation: (location: WorkLocation) => void
}) {
  const workId = props.item.id
  const host = useWorktreeGitCopyHostId(worktreeId)
  const ownership = useWindowOwnershipSnapshot()
  const localOwner = host && isWorkspaceOwnedByThisWindow(worktreeId, host, ownership)
  const displayed = useDisplayedWorkspace()
  const owner = useWorktreeGitCopyHostId(displayed)
  const visible = displayed && owner && isWorkspaceOwnedByThisWindow(displayed, owner, ownership)
  const primary = useMemo(() => ({ workId, worktreeId, host }), [workId, worktreeId, host])
  const navigation = useMemo(() => createWorkNavigation(primary), [primary])
  const selected = useEffectEvent(() => session)
  const allowed = useEffectEvent(
    () =>
      new Set([
        worktreeId,
        ...(props.item.orcaWorktreeIds ?? []),
        ...(props.item.orcaSessions ?? []).map((s) => s.worktreeId),
        ...(props.item.waitingPrompts ?? []).map((s) => s.worktreeId)
      ])
  )
  useLayoutEffect(() => navigation.release, [navigation])
  useLayoutEffect(() => {
    if (localOwner || focusRequest) {
      navigation.navigate(focusRequest, selected(), consumeFocus, allowed())
    }
  }, [navigation, localOwner, focusRequest, consumeFocus])
  useLayoutEffect(() => {
    if (displayed && !visible) {
      navigation.release()
    }
  }, [navigation, displayed, visible])
  const tree = useWorktreeById(displayed)
  const t = useTranslate()
  if (!visible || !displayed) {
    return (
      <p role="status" className="m-auto text-sm text-muted-foreground">
        {localOwner
          ? t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
          : t('workFirst.unavailable', 'Workspace unavailable in this window')}
      </p>
    )
  }
  return (
    <>
      <WorkSessionMenu workspace={displayed} {...props} />
      {displayed !== worktreeId && (
        <div className="flex min-w-0 items-center gap-2 border-b bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            {t('workFirst.viewing', 'Viewing child workspace {{name}}', {
              name: tree?.displayName || tree?.branch || displayed.split('/').at(-1) || displayed
            })}
          </span>
          <Button variant="ghost" size="xs" onClick={() => focusLocation(primary)}>
            <ArrowLeft />
            {t('workFirst.primary', 'Back to primary workspace')}
          </Button>
        </div>
      )}
    </>
  )
}
