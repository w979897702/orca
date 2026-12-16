import { WorkDeliveryActions } from './WorkDeliveryActions'
import type { WorkLocation } from './work-tab-memory'
import { cockpitShortcutTitle } from '@/components/work-board/use-cockpit-shortcuts'
import { useWorkVersionLabel } from '@/components/work-board/work-board-release-calendar'
import {
  trackBoardUsage,
  withBoardUsage,
  boardRpc,
  type Item
} from '@/components/work-board/work-board-rpc'
import { ArrowUpRight, MoreHorizontal, PanelRight } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../shared/work-items/work-board-session'
import { useLayoutEffect, useRef, useState } from 'react'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useDisplayedWorkspace } from './workspace-presentation'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { WorkStagePopover } from './WorkStagePopover'
import type { WorkStageActions } from '@/components/work-board/use-work-stage-actions'
import { trackProgress, workStageLabels } from '@/components/work-board/work-stage-labels'
import {
  workflowStageIds,
  isTrackingTrackStage,
  mainTrackStages,
  trackingTrackStages,
  type WorkflowStageId
} from '../../../shared/work-items/workflow-stages'
import type { WorkPrStatuses } from '../../../shared/work-items/pr-status'
import { useBoardLabels } from '@/components/work-board/work-board-labels'
import { switchShell } from './shell-preferences'

export function WorkHeader({
  primaryWorktreeId,
  focusLocation,
  item,
  prs,
  session,
  details,
  toggleDetails,
  stage,
  stageActions,
  openStage,
  readOnly,
  openWorkspace,
  onStartCoordinator,
  confirmDone,
  openDelivery,
  onDelete,
  detailsRef
}: {
  primaryWorktreeId: string | null
  focusLocation: (location: WorkLocation) => void
  item: Item
  prs: WorkPrStatuses
  session?: WorkBoardSession
  details: boolean
  readOnly: boolean
  stage: WorkflowStageId
  stageActions: WorkStageActions
  openStage: () => void
  toggleDetails: () => void
  onStartCoordinator?: (key: string) => Promise<void>
  openWorkspace: () => Promise<void>
  openDelivery: () => void
  confirmDone: () => Promise<void>
  onDelete: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const groupName = useWorkVersionLabel(item.directDirectory ? null : item.groupName)
  const status = item.display?.status ?? item.status
  const detailsLabel = t('workBoard.native.details', 'Details')
  const workspaceLabel = t('workBoard.native.openInWorkspace', 'Open in workspace')
  const ref = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const header = ref.current
    if (!header) {
      return
    }
    setWidth(header.clientWidth)
    const observer = new ResizeObserver(() => setWidth(header.clientWidth))
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  const normal = width >= 704,
    full = width >= 900
  const workspace = useDisplayedWorkspace()
  const tree = useWorktreeById(workspace)
  const repo = useRepoById(tree?.repoId ?? null)
  const child =
    workspace && workspace !== primaryWorktreeId && tree
      ? [repo?.displayName, tree.branch.replace(/^refs\/heads\//, '')].filter(Boolean).join(' / ')
      : ''
  const labels = workStageLabels(t, item.workflowPreset)
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const progress =
    item.workflowPreset === 'standard'
      ? trackProgress(item, t)
      : `${stages.indexOf(stage) + 1}/${stages.length}`
  const track = isTrackingTrackStage(stage)
    ? trackingTrackStages(item.workflowPreset)
    : mainTrackStages(item.workflowPreset, item.workflowStages)
  const completed = track.filter((id) =>
    ['done', 'skipped'].includes(item.workflowStages[id]?.status ?? 'idle')
  ).length
  const ratio =
    item.workflowPreset === 'standard' && track.length ? `${completed}/${track.length}` : progress
  const stageName = labels[stage]
  const title = [item.identifier, item.title, groupName].filter(Boolean).join(' · ')
  const start = async () => {
    const { key } = await boardRpc('openCoordinator', { id: item.id, presentation: 'background' })
    trackBoardUsage('coordinator')
    await onStartCoordinator?.(key)
  }
  function run(action: () => Promise<void>) {
    void action().catch((e) => toast.error(String(e)))
  }
  return (
    <header
      ref={ref}
      data-work-header=""
      className="flex h-10 min-w-0 shrink-0 items-center gap-1 whitespace-nowrap px-2"
    >
      <span title={statuses[status]} className="shrink-0 font-mono text-2xs text-muted-foreground">
        {item.identifier}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <h1
            tabIndex={0}
            className="min-w-0 flex-1 truncate rounded-sm px-1 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring"
          >
            {item.title}
          </h1>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm break-words">{title}</TooltipContent>
      </Tooltip>
      {child ? (
        <Badge variant="compactOutline" title={child} className="max-w-1/4 shrink-0">
          <span className="truncate">{child}</span>
        </Badge>
      ) : (
        normal &&
        groupName && (
          <span
            title={groupName}
            className="max-w-24 shrink-0 truncate px-1 text-xs text-muted-foreground tabular-nums"
          >
            {groupName}
          </span>
        )
      )}
      {!item.directDirectory && (
        <WorkStagePopover {...{ item, stage, stageActions, openStage }}>
          <Button
            size="pill"
            variant="outline"
            className="shrink-0"
            title={`${stageName} · ${progress}`}
            data-stage-trigger=""
          >
            <span className={full ? 'max-w-48 truncate' : 'max-w-24 truncate'}>{stageName}</span>
            {normal && <span className="tabular-nums">· {ratio}</span>}
          </Button>
        </WorkStagePopover>
      )}
      {!readOnly && (
        <WorkDeliveryActions
          {...{ item, workspace, focusLocation, prs, openDelivery }}
          primary={primaryWorktreeId}
        />
      )}
      <Button
        size="icon-sm"
        variant={details ? 'secondary' : 'ghost'}
        data-work-details=""
        aria-label={detailsLabel}
        ref={detailsRef}
        title={cockpitShortcutTitle(detailsLabel, 'KeyD')}
        aria-pressed={details}
        onClick={withBoardUsage('detail', toggleDetails)}
      >
        <PanelRight />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('workBoard.native.more', 'More actions')}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-work-popup="" align="end">
          {onStartCoordinator && (
            <DropdownMenuItem onSelect={() => run(start)}>
              {t('workBoard.native.startCoordinator', 'Start coordinator')}
            </DropdownMenuItem>
          )}
          {session && (
            <DropdownMenuItem onSelect={() => run(openWorkspace)}>
              <ArrowUpRight />
              {workspaceLabel}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => switchShell(false)}>
            {t('workFirst.native', 'Switch to native Orca view')}
          </DropdownMenuItem>
          {!readOnly && ['in_review', 'pending'].includes(status) && (
            <DropdownMenuItem onSelect={() => run(confirmDone)}>
              {t('workBoard.native.confirmDone', 'Confirm completion')}
            </DropdownMenuItem>
          )}
          {!readOnly && (
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              {t('workBoard.native.deleteWork', 'Delete Work')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
