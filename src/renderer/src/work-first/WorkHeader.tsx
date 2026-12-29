import { cockpitShortcutTitle } from '@/components/work-board/use-cockpit-shortcuts'
import { useWorkVersionLabel } from '@/components/work-board/work-board-release-calendar'
import {
  trackBoardUsage,
  withBoardUsage,
  boardRpc,
  type Item
} from '@/components/work-board/work-board-rpc'
import {
  ArrowUpRight,
  ChevronDown,
  FileText,
  MoreHorizontal,
  PanelRight,
  Pencil
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useDropdownMenuClose
} from '@/components/ui/dropdown-menu'
import { useWorkLink } from '@/components/work-board/WorkResourceLinks'
import { workTechSpecs, type WorkResource } from '../../../shared/work-items/quick-intake'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../shared/work-items/work-board-session'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useDisplayedWorkspace } from './workspace-presentation'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { WorkStagePopover } from './WorkStagePopover'
import type { WorkStageActions } from '@/components/work-board/use-work-stage-actions'
import { trackProgress, workStageLabels } from '@/components/work-board/work-stage-labels'
import {
  visibleWorkStages,
  isTrackingTrackStage,
  mainTrackStages,
  trackingTrackStages,
  type WorkflowStageId
} from '../../../shared/work-items/workflow-stages'
import { useBoardLabels } from '@/components/work-board/work-board-labels'
import { switchShell } from './shell-preferences'

type Specs = ReturnType<typeof workTechSpecs>

function SpecMenuItems({ specs }: { specs: Specs }) {
  const openLink = useWorkLink()
  const close = useDropdownMenuClose()
  return specs.map(({ name, url }) => (
    <DropdownMenuItem
      key={url}
      title={`${name}\n${url}`}
      onClick={(event) => {
        // useWorkLink 会取消默认点击，需主动关闭菜单。
        openLink(event, url)
        close()
      }}
    >
      <FileText />
      <span className="min-w-0 wrap-anywhere">{name}</span>
    </DropdownMenuItem>
  ))
}

function SpecButtons({ specs, label, pair }: { specs: Specs; label: string; pair: boolean }) {
  const t = useTranslate()
  const openLink = useWorkLink()
  if (specs.length > (pair ? 2 : 1)) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button data-work-spec="" variant="ghost-muted-disclosure" size="xs">
            <FileText />
            <span className="max-w-24 truncate">{label}</span> ({specs.length})
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-work-popup="" align="end" className="max-w-sm">
          <SpecMenuItems specs={specs} />
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const labels = specs.map(({ name }) => {
    if (/客户端|前端|Android|iOS|Web/i.test(name)) {
      return t('workFirst.clientSpec', 'Client design')
    }
    if (/服务端|后端|Server/i.test(name)) {
      return t('workFirst.serverSpec', 'Server design')
    }
    return label
  })
  if (labels.length === 2 && labels[0] === labels[1]) {
    const names = specs.map(({ name }) =>
      name.replace(/\s*(技术方案|技术设计)\s*/gu, ' ').replace(/^[\s·:：-]+|[\s·:：-]+$/gu, '')
    )
    const samePrefix = names[0].slice(0, 6) === names[1].slice(0, 6)
    names.forEach((name, index) => {
      labels[index] = samePrefix ? `${index + 1} · ${name || labels[index]}` : name || labels[index]
    })
  }
  return specs.map(({ name, url }, index) => (
    <Button
      key={url}
      data-work-spec=""
      variant="ghost-muted"
      size="xs"
      title={`${name}\n${url}`}
      onClick={(event) => openLink(event, url)}
    >
      <FileText />
      <span className="max-w-24 truncate">{labels[index]}</span>
    </Button>
  ))
}

export function WorkHeader({
  primaryWorktreeId,
  workspaceResources,
  item,
  session,
  details,
  toggleDetails,
  editDescription,
  stage,
  stageActions,
  openStage,
  readOnly,
  openWorkspace,
  onStartCoordinator,
  reopenButton,
  confirmDone,
  onDelete,
  detailsRef
}: {
  primaryWorktreeId: string | null
  workspaceResources?: WorkResource[]
  item: Item
  session?: WorkBoardSession
  details: boolean
  readOnly: boolean
  stage: WorkflowStageId
  stageActions: WorkStageActions
  openStage: () => void
  toggleDetails: () => void
  editDescription: () => void
  onStartCoordinator?: (key: string) => Promise<void>
  openWorkspace: () => Promise<void>
  reopenButton: React.ReactNode
  confirmDone: () => Promise<void>
  onDelete: () => void
  detailsRef: React.RefObject<HTMLButtonElement | null>
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const groupName = useWorkVersionLabel(item.directDirectory ? null : item.groupName)
  const status = item.display?.status ?? item.status
  const editLabel = t('workBoard.native.editTitleAndDescription', 'Edit title and description')
  const detailsLabel = t('workBoard.native.details', 'Details')
  const workspaceLabel = t('workBoard.native.openInWorkspace', 'Open in workspace')
  const ref = useRef<HTMLDivElement>(null)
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
  const specs = useMemo(
    () => workTechSpecs(item.description, workspaceResources),
    [item.description, workspaceResources]
  )
  const specLabel = t('workBoard.stages.techDesign', 'Technical design')
  const workspace = useDisplayedWorkspace()
  const tree = useWorktreeById(workspace)
  const repo = useRepoById(tree?.repoId ?? null)
  const child =
    workspace && workspace !== primaryWorktreeId && tree
      ? [repo?.displayName, tree.branch.replace(/^refs\/heads\//, '')].filter(Boolean).join(' / ')
      : ''
  const labels = workStageLabels(t, item.workflowPreset)
  const stages: readonly WorkflowStageId[] = visibleWorkStages(item)
  const progress =
    item.workflowPreset !== 'quick_fix'
      ? trackProgress(item, t)
      : `${stages.indexOf(stage) + 1}/${stages.length}`
  const track = isTrackingTrackStage(stage)
    ? trackingTrackStages(item.workflowPreset)
    : mainTrackStages(item)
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
    <div
      ref={ref}
      data-work-current=""
      className="flex min-w-0 flex-1 items-center gap-1 whitespace-nowrap"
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
      {normal && specs.length > 0 && (
        <SpecButtons specs={specs} label={specLabel} pair={full && (!child || width >= 1100)} />
      )}
      {normal && !readOnly && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={editLabel}
              onClick={editDescription}
            >
              <Pencil />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {editLabel}
          </TooltipContent>
        </Tooltip>
      )}
      {child ? (
        <Badge
          variant="compactOutline"
          title={child}
          className={normal && !full && specs.length ? 'max-w-28' : 'max-w-1/4'}
        >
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
      {reopenButton}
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
        <DropdownMenuContent data-work-popup="" align="end" className="max-w-sm">
          {!normal && specs.length > 0 && (
            <>
              <DropdownMenuLabel>{specLabel}</DropdownMenuLabel>
              <SpecMenuItems specs={specs} />
              <DropdownMenuSeparator />
            </>
          )}
          {!normal && !readOnly && (
            <DropdownMenuItem onSelect={editDescription}>
              <Pencil />
              {t('workBoard.native.editDescription', 'Edit description')}
            </DropdownMenuItem>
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
          {!readOnly && !['done', 'canceled'].includes(item.status) && (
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
    </div>
  )
}
