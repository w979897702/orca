import { useEffect, useEffectEvent } from 'react'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import {
  releaseCalendarDay,
  normalizeVersionKey,
  releaseCountdown
} from '../../../../shared/work-items/release-calendar'
import { type boardVersions, countdownLabel } from './work-board-release-calendar'
import { ChevronRight, ListFilter, PanelLeftClose } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  needsWorkDecision,
  workPriorityRank
} from '../../../../shared/work-items/work-board-decisions'
import {
  workflowStageIds,
  type WorkflowStageId
} from '../../../../shared/work-items/workflow-stages'
import { statusColors, useBoardLabels } from './work-board-labels'
import type { Item } from './work-board-rpc'
import { currentWorkStage, nextWorkStage, workStageLabels } from './work-stage-labels'

import { Badge } from '@/components/ui/badge'
import { workPrStatus, type WorkPrStatuses } from '../../../../shared/work-items/pr-status'

function attentionPrs(item: Item, prs: WorkPrStatuses) {
  if (['done', 'canceled'].includes(item.display?.status ?? item.status)) {
    return []
  }
  return (item.deliverySummary?.prUrls ?? []).flatMap((raw) => {
    const pr = workPrStatus(raw, prs)
    return pr?.needsAttention ? [pr] : []
  })
}

export function commandNeedsDecision(item: Item, prs: WorkPrStatuses) {
  return needsWorkDecision(item) || attentionPrs(item, prs).length > 0
}

export function useCockpitShortcuts(cockpit: boolean, move: (step: number) => string | undefined) {
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier =
      getShortcutPlatform() === 'darwin'
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
    if (
      !modifier ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented ||
      isEditableTarget(event.target) ||
      document.body.hasAttribute('data-modal-overlay-open') ||
      (event.target instanceof Element &&
        event.target.closest(
          '[role="dialog"], [role="menu"], [role="listbox"], [data-workspace-composer-root]'
        ))
    ) {
      return
    }
    if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') {
      return
    }
    if (move(event.code === 'BracketRight' ? 1 : -1)) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  useEffect(() => {
    if (!cockpit) {
      return
    }
    window.addEventListener('keydown', handleShortcut, true)
    return () => window.removeEventListener('keydown', handleShortcut, true)
  }, [cockpit])
}

const groupOrder = ['in_review', 'in_progress', 'todo', 'pending'] as const

export function groupCommandItems(items: Item[], prs: WorkPrStatuses) {
  const groups: Record<(typeof groupOrder)[number] | 'history', Item[]> = {
    in_review: [],
    in_progress: [],
    todo: [],
    pending: [],
    history: []
  }
  for (const item of items) {
    const status = item.display?.status ?? item.status
    if (status === 'done' || status === 'canceled') {
      groups.history.push(item)
    } else {
      groups[commandNeedsDecision(item, prs) ? 'in_review' : status].push(item)
    }
  }
  groups.in_review.sort(
    (a, b) =>
      Number(!!b.waiting) - Number(!!a.waiting) ||
      workPriorityRank[a.priority] - workPriorityRank[b.priority]
  )
  return groups
}

export function filterCommandItems(
  items: Item[],
  query: string,
  version: string | null,
  prs: WorkPrStatuses
) {
  const needle = query.trim().toLowerCase()
  const matching = items.filter((i) =>
    [i.title, i.identifier, i.groupName, i.description, i.liveSummary]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  )
  const groups = groupCommandItems(
    version ? matching.filter((i) => normalizeVersionKey(i.groupName ?? '') === version) : matching,
    prs
  )
  return { needle, matching, groups }
}

export function visibleCommandItems(
  groups: ReturnType<typeof groupCommandItems>,
  decisionsOnly: boolean,
  history: boolean
) {
  if (decisionsOnly) {
    return groups.in_review
  }
  return [...groupOrder.flatMap((key) => groups[key]), ...(history ? groups.history : [])]
}

function CommandRow({
  item,
  prs,
  selected,
  select
}: {
  item: Item
  prs: WorkPrStatuses
  selected: boolean
  select: (id: string) => void
}) {
  const t = useTranslate()
  const { presets, statuses } = useBoardLabels()
  const status = item.display?.status ?? item.status
  const stages: readonly WorkflowStageId[] = workflowStageIds[item.workflowPreset]
  const attention = attentionPrs(item, prs)
  const activeStage = currentWorkStage(item)
  const stage =
    activeStage ??
    nextWorkStage(item)?.next ??
    stages.find((id) => (item.workflowStages[id]?.status ?? 'idle') === 'idle')
  const label =
    status === 'done' || status === 'canceled'
      ? statuses[status]
      : item.autoPilotUntil
        ? t('workBoard.cockpit.autoPilot', 'Auto-pilot')
        : stage && (item.workflowPreset === 'standard' || activeStage)
          ? `${workStageLabels(t, item.workflowPreset)[stage]} · ${stages.indexOf(stage) + 1}/${stages.length}`
          : presets[item.workflowPreset]
  return (
    <div data-current={selected} className="rounded-md data-[current=true]:bg-accent">
      <Button
        size="menu"
        variant={selected ? 'ghost-on-accent-inset' : 'ghost-inset'}
        data-work-row={item.id}
        data-current={selected}
        aria-current={selected || undefined}
        onClick={() => select(item.id)}
        className="h-auto w-full text-left"
      >
        <span className="grid w-full min-w-0 gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden
              className={`size-1.5 shrink-0 rounded-full ${item.waiting ? statusColors.in_review : statusColors[status]}`}
            />
            <span title={item.title} className="min-w-0 flex-1 truncate text-[13px] font-medium">
              {item.title}
            </span>
            <span className="shrink-0 font-mono text-3xs text-muted-foreground">
              {item.identifier}
            </span>
          </span>
          {attention.length > 0 && (
            <span className="flex flex-wrap gap-1 pl-3">
              {attention.some((pr) => pr.ciState === 'failing') && (
                <Badge variant="urgent">{t('workBoard.sentinel.ciFailed', 'CI failed')}</Badge>
              )}
              {attention.some((pr) => pr.reviewState === 'changes_requested') && (
                <Badge variant="warning">
                  {t('workBoard.sentinel.reviewChanges', 'Review changes requested')}
                </Badge>
              )}
            </span>
          )}
          <span title={item.liveSummary} className="truncate pl-3 text-2xs text-muted-foreground">
            {[label, item.liveSummary].filter(Boolean).join(' · ')}
          </span>
        </span>
      </Button>
    </div>
  )
}

export function WorkBoardCommandList({
  groups,
  prs,
  decisionsOnly,
  toggleDecisions,
  versions,
  version,
  setVersion,
  history,
  toggleHistory,
  selected,
  select,
  move,
  collapse
}: {
  groups: ReturnType<typeof groupCommandItems>
  prs: WorkPrStatuses
  decisionsOnly: boolean
  versions: ReturnType<typeof boardVersions>
  version: string | null
  setVersion: (key: string | null) => void
  toggleDecisions: () => void
  history: boolean
  toggleHistory: () => void
  selected?: string
  select: (id: string) => void
  move: (step: number, fromId?: string) => string | undefined
  collapse: () => void
}) {
  const t = useTranslate()
  const { statuses } = useBoardLabels()
  const today = releaseCalendarDay()
  const activeVersions = versions.filter(
    (row) =>
      row.version === version ||
      row.activeWork ||
      !row.entry?.releaseDate ||
      row.entry.releaseDate >= today
  )
  const decisionLabel = t('workBoard.inbox.title', 'Decision inbox')
  const collapseLabel = t('workBoard.cockpit.collapse', 'Collapse command list')
  function rows(items: Item[]) {
    return items.map((item) => (
      <CommandRow
        prs={prs}
        key={item.id}
        item={item}
        selected={item.id === selected}
        select={select}
      />
    ))
  }
  return (
    <nav
      aria-label={t('workBoard.cockpit.list', 'Command list')}
      className="flex min-h-0 w-[276px] max-w-[40%] shrink-0 flex-col border-r"
      onKeyDown={(e) => {
        if (
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')
        ) {
          return
        }
        e.preventDefault()
        const row =
          e.target instanceof Element
            ? e.target.closest<HTMLButtonElement>('[data-work-row]')
            : null
        const id = move(e.key === 'ArrowDown' ? 1 : -1, row?.dataset.workRow)
        if (id) {
          e.currentTarget
            .querySelector<HTMLButtonElement>(`[data-work-row="${CSS.escape(id)}"]`)
            ?.focus()
        }
      }}
    >
      <header className="flex h-11 shrink-0 items-center justify-between border-b px-3">
        <Button
          size="pill"
          variant={decisionsOnly ? 'secondary' : 'outline'}
          aria-pressed={decisionsOnly}
          onClick={toggleDecisions}
        >
          <ListFilter /> {decisionLabel} ({groups.in_review.length})
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={collapseLabel} onClick={collapse}>
              <PanelLeftClose />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{collapseLabel}</TooltipContent>
        </Tooltip>
      </header>
      {versions.length > 0 && (
        <div className="scrollbar-sleek flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5">
          <Button
            size="pill"
            variant={!version ? 'secondary' : 'ghost'}
            aria-pressed={!version}
            onClick={() => setVersion(null)}
          >
            {t('workBoard.calendar.all', 'All')}
          </Button>
          {activeVersions.map((row) => {
            const countdown = row.entry && releaseCountdown(row.entry, today)
            return (
              <Button
                key={row.version}
                size="pill"
                variant={version === row.version ? 'secondary' : 'outline'}
                aria-pressed={version === row.version}
                onClick={() => setVersion(version === row.version ? null : row.version)}
                className="shrink-0"
              >
                {countdown?.urgency === 'urgent' && (
                  <span aria-hidden className="size-1.5 rounded-full bg-status-warning-text" />
                )}
                {row.label}
                {countdown && ` · ${countdownLabel(t, countdown)}`}
              </Button>
            )
          })}
        </div>
      )}
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto p-2">
        {groupOrder.map(
          (key) =>
            (!decisionsOnly || key === 'in_review') &&
            groups[key].length > 0 && (
              <section key={key} className="mb-3">
                <h2 className="flex items-center gap-2 px-2 py-1 text-2xs font-semibold text-muted-foreground">
                  <span aria-hidden className={`size-1.5 rounded-full ${statusColors[key]}`} />
                  {key === 'in_review' ? decisionLabel : statuses[key]}
                </h2>
                {rows(groups[key])}
              </section>
            )
        )}
        {!decisionsOnly && groups.history.length > 0 && (
          <section className="border-t pt-1">
            <Button size="xs" variant="ghost-inset" aria-expanded={history} onClick={toggleHistory}>
              <ChevronRight className={history ? 'rotate-90' : undefined} />{' '}
              {t('workBoard.native.history', 'History')} ({groups.history.length})
            </Button>
            {history && rows(groups.history)}
          </section>
        )}
      </div>
    </nav>
  )
}
