import { WorkDeliveryActions } from './WorkDeliveryActions'
import type { WorkLocation } from './work-tab-memory'
import { summarizeAllChanges } from '@/components/right-sidebar/source-control/panel/change-scope'
import { cockpitShortcutTitle } from '@/components/work-board/use-cockpit-shortcuts'
import { useWorkVersionLabel } from '@/components/work-board/work-board-release-calendar'
import {
  trackBoardUsage,
  withBoardUsage,
  boardRpc,
  type Item
} from '@/components/work-board/work-board-rpc'
import {
  ArrowRight,
  ArrowUpRight,
  MoreHorizontal,
  PanelRight,
  Files,
  ListChecks
} from 'lucide-react'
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
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { useDisplayedWorkspace } from './workspace-presentation'
import { openChanges } from './code-sidebar-adapter'
import { workPrStatus, workPrUrls } from '../../../shared/work-items/pr-status'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { WorkStagePopover } from './WorkStagePopover'
import type { WorkStageActions } from '@/components/work-board/use-work-stage-actions'
import { trackProgress, workStageLabels } from '@/components/work-board/work-stage-labels'
import { workflowStageIds, type WorkflowStageId } from '../../../shared/work-items/workflow-stages'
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
  blockerCount,
  openDelivery,
  onDelete,
  detailsRef,
  nextDecision,
  otherDecisions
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
  blockerCount: number
  openDelivery: () => void
  confirmDone: () => Promise<void>
  onDelete: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
  nextDecision: () => void
  otherDecisions: number
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const groupName = useWorkVersionLabel(item.groupName)
  const status = item.display?.status ?? item.status
  const nextLabel = t('workBoard.cockpit.nextDecision', 'Next decision ({{count}})', {
    count: otherDecisions
  })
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
    full = width >= 900,
    narrow = width < 552
  const workspace = useDisplayedWorkspace()
  const tree = useWorktreeById(workspace)
  const repo = useRepoById(tree?.repoId ?? null)
  const child =
    workspace && workspace !== primaryWorktreeId && tree
      ? [repo?.displayName, tree.branch.replace(/^refs\/heads\//, '')].filter(Boolean).join(' / ')
      : ''
  const displayed = repo && !isFolderRepo(repo) ? workspace : null
  const entries = useAppStoreEntry('gitStatusByWorktree', displayed)
  const huge = useAppStoreEntry('gitStatusHugeByWorktree', displayed)
  const error = useAppStoreEntry('gitStatusReadErrorByWorktree', displayed)
  const branch = useAppStoreEntry('gitBranchChangesByWorktree', displayed)
  const comparison = useAppStoreEntry('gitBranchCompareSummaryByWorktree', displayed)
  const total = useAppStoreEntry('gitBranchLineTotalByWorktree', displayed)
  const changesSummary =
    entries && !huge && !error
      ? summarizeAllChanges(entries, branch ?? [], comparison, total)
      : null
  const count = changesSummary?.files ?? '…'
  const stats = full && changesSummary?.files ? changesSummary.lines : null
  const labels = workStageLabels(t, item.workflowPreset)
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const progress =
    item.workflowPreset === 'standard'
      ? trackProgress(item, t)
      : `${stages.indexOf(stage) + 1}/${stages.length}`
  const stageName = item.directDirectory
    ? t('workBoard.direct.label', 'Original directory')
    : labels[stage]
  const title = [item.identifier, item.title, groupName].filter(Boolean).join(' · ')
  const delivery = t('workBoard.delivery.title', 'Delivery sheet')
  const changes = t('workFirst.changes', 'Changed files')
  const urls = workPrUrls(item)
  const pr = urls.length === 1 ? workPrStatus(urls[0], prs) : undefined
  const prLabel =
    pr?.state === 'MERGED'
      ? t('workFirst.merged', 'Merged')
      : pr?.state === 'CLOSED'
        ? t('workFirst.closed', 'Closed')
        : pr?.state === 'OPEN'
          ? t('workFirst.open', 'Open')
          : null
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
      className="flex h-10 min-w-0 shrink-0 items-center gap-1 whitespace-nowrap border-b px-2"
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
          <Badge variant="compactOutline" title={groupName} className="max-w-24 shrink-0">
            <span className="truncate">{groupName}</span>
          </Badge>
        )
      )}
      <WorkStagePopover {...{ item, stage, stageActions, openStage }}>
        <Button
          size="pill"
          variant="outline"
          className="shrink-0"
          title={`${stageName} · ${progress}`}
          onClick={item.directDirectory ? openStage : undefined}
          data-stage-trigger=""
        >
          <span className={full ? 'max-w-48 truncate' : 'max-w-24 truncate'}>{stageName}</span>
          {normal && !item.directDirectory && (
            <span className="max-w-32 truncate text-2xs text-muted-foreground">{progress}</span>
          )}
        </Button>
      </WorkStagePopover>
      {!readOnly && (
        <WorkDeliveryActions
          {...{ item, workspace, focusLocation, prs, openDelivery }}
          primary={primaryWorktreeId}
        />
      )}
      {!narrow && (
        <>
          {displayed && (
            <Button
              variant="ghost"
              size="sm"
              title={error || changes}
              aria-label={changes}
              className="shrink-0"
              onClick={() => openChanges(displayed)}
            >
              <Files />
              {count}
              {stats && (
                <>
                  <span className="text-status-success">+{stats.added}</span>
                  <span className="text-destructive">−{stats.removed}</span>
                </>
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={withBoardUsage('detail', openDelivery)}
            aria-label={delivery}
            title={delivery}
          >
            <ListChecks />
            {blockerCount || '✓'}
            {full && urls.length > 0 && (
              <span className="max-w-28 truncate">
                {t('worktreeJumpPalette.matchLabel.pr', 'PR')} {prLabel ?? urls.length}
              </span>
            )}
          </Button>
          {normal && otherDecisions > 0 && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={nextLabel}
              title={cockpitShortcutTitle(nextLabel, 'KeyJ')}
              onClick={() => {
                trackBoardUsage('next')
                nextDecision()
              }}
            >
              <ArrowRight />
            </Button>
          )}
        </>
      )}
      <Button
        size="icon-sm"
        variant={details ? 'secondary' : 'ghost'}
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
        <DropdownMenuContent align="end">
          {narrow && displayed && (
            <DropdownMenuItem onSelect={() => openChanges(displayed)}>{changes}</DropdownMenuItem>
          )}
          {narrow && <DropdownMenuItem onSelect={openDelivery}>{delivery}</DropdownMenuItem>}
          {!normal && otherDecisions > 0 && (
            <DropdownMenuItem onSelect={nextDecision}>{nextLabel}</DropdownMenuItem>
          )}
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
