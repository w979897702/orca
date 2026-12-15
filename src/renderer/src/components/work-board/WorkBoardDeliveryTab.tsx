import { WorkBoardFinishCheck } from './WorkBoardFinishCheck'
import type { WorkFinishBlocker } from '../../../../shared/work-items/work-finish-blockers'
import { useRef, useState } from 'react'
import { useKeepFloatingTerminalTriggerClear } from '@/components/floating-terminal/trigger/floating-terminal-trigger-keep-clear'
import {
  Check,
  Circle,
  CircleCheck,
  CircleDot,
  CircleMinus,
  ExternalLink,
  GitBranch,
  Pencil,
  RefreshCw,
  Undo2
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { mainTrackStages, trackingTrackStages } from '../../../../shared/work-items/workflow-stages'
import { WorkBoardDeliveryImages } from './WorkBoardDeliveryImages'
import { deliveryLabels, DeliveryEditor, reviewStatuses } from './WorkBoardDeliveryEditor'
export { reviewStatuses } from './WorkBoardDeliveryEditor'
import { Action } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'
import { workStageLabels } from './work-stage-labels'

import {
  workPrUrls,
  workPrStatus,
  type WorkPrStatuses
} from '../../../../shared/work-items/pr-status'
import { WorkBoardPrBadges } from './WorkBoardPrBadges'

export function WorkRepositoryStatusList({
  item,
  workspace,
  showPaths = false
}: {
  item: Item
  workspace?: Workspace
  showPaths?: boolean
}) {
  const t = useTranslate()
  const statuses = item.workspaceGitStatus?.repositories ?? []
  const bindings =
    workspace?.repositories.filter((repo) => repo.status !== 'cleaned') ??
    statuses.map((repo) => ({
      repositoryId: repo.repositoryId,
      name: repo.name ?? repo.repositoryId,
      worktreePath: null,
      branchName: null
    }))
  if (!bindings.length) {
    return <p>{t('workBoard.delivery.noRepos', 'No linked repositories')}</p>
  }
  return (
    <ul className="grid gap-1.5">
      {bindings.map((repo) => {
        const status = statuses.find((entry) => entry.repositoryId === repo.repositoryId)
        const dirty = !status?.error && status?.hasChanges
        return (
          <li key={repo.repositoryId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong className="font-medium">{repo.name}</strong>
            <span className="inline-flex items-center gap-1 font-mono">
              <GitBranch className="size-3" />
              {repo.branchName ?? workspace?.branchName}
            </span>
            <Badge
              variant={dirty ? 'warning' : 'compactOutline'}
              title={status?.error ?? undefined}
            >
              {!status || status.error || status.hasChanges === null
                ? t('workBoard.native.unknownGit', 'Git status pending')
                : dirty
                  ? t('workBoard.native.dirtyGit', 'Uncommitted or unpushed changes')
                  : t('workBoard.native.clean', 'Clean')}
            </Badge>
            {showPaths && repo.worktreePath && (
              <span
                className="min-w-0 truncate font-mono text-2xs text-muted-foreground"
                title={repo.worktreePath}
              >
                {repo.worktreePath}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function WorkBoardDeliveryTab({
  runDataReview,
  blockers,
  openTodos,
  updateStatus,
  item,
  workspace,
  prs,
  refresh
}: {
  item: Item
  runDataReview: () => Promise<void>
  blockers: WorkFinishBlocker[]
  openTodos: () => void
  updateStatus: (status: 'done' | 'in_progress') => Promise<void>
  workspace?: Workspace
  prs: WorkPrStatuses
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const stageLabels = workStageLabels(t, item.workflowPreset)
  const standard = item.workflowPreset === 'standard'
  const groups = [
    {
      label: standard ? t('workBoard.stages.feature', 'Feature') : '',
      ids: mainTrackStages(item.workflowPreset, item.workflowStages)
    },
    {
      label: t('workBoard.stages.tracking', 'Tracking'),
      ids: trackingTrackStages(item.workflowPreset)
    }
  ]
  const statuses = {
    idle: [Circle, t('workBoard.stages.idle', 'Not started')],
    done: [CircleCheck, t('workBoard.native.done', 'Done')],
    skipped: [CircleMinus, t('workBoard.stages.skipped', 'Skipped')],
    in_progress: [CircleDot, t('workBoard.native.inProgress', 'In progress')]
  } as const
  const fields = deliveryLabels(t)
  const summary = item.deliverySummary
  const ended = !!workspace?.archivedAt || ['done', 'canceled'].includes(item.status)
  const footer = useRef<HTMLElement>(null)
  useKeepFloatingTerminalTriggerClear(footer, !ended)
  const verdict = summary?.reviewStatus ?? 'pending'
  const heading = 'mb-2 text-xs font-semibold'
  return (
    <div className="grid divide-y text-xs">
      <section className="pb-3">
        {!ended && (
          <div className="mb-3">
            <WorkBoardFinishCheck
              blockers={blockers}
              preset={item.workflowPreset}
              openTodos={openTodos}
            />
          </div>
        )}
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">{t('workBoard.delivery.stages', 'Stage checklist')}</h3>
          <div className="flex flex-wrap gap-1">
            <Action size="xs" variant="outline" run={runDataReview}>
              {t('workBoard.calendar.workData', 'View release data')}
            </Action>
            <Action
              size="xs"
              variant="ghost"
              disabled={ended && !summary?.prUrls?.length}
              run={async () => {
                await boardRpc('pr.refresh', { workId: item.id })
                await refresh()
              }}
            >
              <RefreshCw />
              {t('workBoard.sentinel.refreshPr', 'Refresh PR status')}
            </Action>
          </div>
        </div>
        {groups
          .filter((group) => group.ids.length)
          .map(({ label, ids }) => (
            <div key={ids[0]}>
              {label && (
                <h4 className="my-1.5 text-muted-foreground">
                  {label} · {ids.length}
                </h4>
              )}
              <ul className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                {ids.map((stage) => {
                  const status = item.workflowStages[stage]?.status ?? 'idle'
                  const [Icon, label] = statuses[status]
                  return (
                    <li key={stage} title={label} className="flex min-w-0 items-center gap-1.5">
                      <Icon
                        aria-label={label}
                        className={
                          status === 'done'
                            ? 'size-3.5 shrink-0 text-status-success'
                            : 'size-3.5 shrink-0 text-muted-foreground'
                        }
                      />
                      <span
                        className={
                          status === 'skipped' ? 'line-through text-muted-foreground' : undefined
                        }
                      >
                        {stageLabels[stage]}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
      </section>
      <section className="py-3">
        <h3 className={heading}>{t('workBoard.delivery.repos', 'Repository changes')}</h3>
        <WorkRepositoryStatusList item={item} workspace={workspace} />
      </section>
      <section className="py-3">
        <div className="mb-2 flex items-center justify-between gap-1">
          <h3 className="font-semibold">
            {t('workBoard.delivery.summary', 'Delivery and acceptance')}
          </h3>
          {!ended && !editing && (
            <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
              <Pencil />
              {t('workBoard.delivery.edit', 'Edit summary')}
            </Button>
          )}
        </div>
        {editing && !ended ? (
          <DeliveryEditor item={item} refresh={refresh} close={() => setEditing(false)} />
        ) : (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 [&>dt]:text-muted-foreground">
            <dt>{fields.prUrls}</dt>
            <dd>
              {workPrUrls(item).length
                ? workPrUrls(item).map((url) => {
                    const pr = workPrStatus(url, prs)
                    return (
                      <div key={url} className="mb-2 grid gap-1 last:mb-0">
                        <a
                          className="block break-all underline underline-offset-2"
                          href={url}
                          onClick={(e) => {
                            e.preventDefault()
                            void openSystemHttpLink(url)
                          }}
                        >
                          {url} <ExternalLink aria-hidden className="inline size-3" />
                        </a>
                        {pr && <WorkBoardPrBadges item={item} pr={pr} />}
                        {item.prDiscovery?.urls.includes(url) && (
                          <Action
                            size="xs"
                            variant="outline"
                            run={async () => {
                              await boardRpc('delivery.set', { id: item.id, adoptPrUrl: url })
                              await refresh()
                            }}
                          >
                            {t('workBoard.sentinel.adopt', 'Add to delivery')}
                          </Action>
                        )}
                      </div>
                    )
                  })
                : '—'}
              {item.prDiscovery?.error && (
                <p className="text-destructive">{item.prDiscovery.error}</p>
              )}
              {item.prDiscovery?.candidates.map((url) => (
                <button
                  type="button"
                  key={url}
                  className="block break-all text-left underline"
                  onClick={() => void openSystemHttpLink(url)}
                >
                  {t('workBoard.sentinel.candidate', 'Unverified PR')} {url}
                </button>
              ))}
            </dd>
            <dt>{fields.reviewSummary}</dt>
            <dd>
              <Badge variant={verdict === 'changes_requested' ? 'warning' : 'compactOutline'}>
                {reviewStatuses(t)[verdict]}
              </Badge>
              {summary?.reviewSummary && (
                <p className="mt-1 whitespace-pre-wrap">{summary.reviewSummary}</p>
              )}
            </dd>
            <dt>{fields.uiSummary}</dt>
            <dd className="whitespace-pre-wrap">{summary?.uiSummary || '—'}</dd>
            {!!summary?.uiEvidence?.length && (
              <dd className="col-span-2">
                <WorkBoardDeliveryImages
                  key={summary.updatedAt}
                  id={item.id}
                  images={summary.uiEvidence}
                />
              </dd>
            )}
            <dt>{fields.trackingSummary}</dt>
            <dd className="whitespace-pre-wrap">{summary?.trackingSummary || '—'}</dd>
            <dt>{fields.risks}</dt>
            <dd>
              {summary?.risks?.length ? (
                <ul className="list-disc space-y-1 pl-4">
                  {summary.risks.map((risk) => (
                    <li key={risk}>{risk}</li>
                  ))}
                </ul>
              ) : (
                '—'
              )}
            </dd>
          </dl>
        )}
      </section>
      {!ended && (
        <footer ref={footer} className="flex flex-wrap items-center justify-end gap-1.5 pt-3">
          <Action
            size="xs"
            disabled={item.status === 'in_progress' || editing}
            run={() => updateStatus('in_progress')}
          >
            <Undo2 />
            {t('workBoard.delivery.return', 'Return to in progress')}
          </Action>
          <Action size="xs" variant="default" disabled={editing} run={() => updateStatus('done')}>
            <Check />
            {t('workBoard.delivery.confirm', 'Confirm delivery (mark done)')}
          </Action>
        </footer>
      )}
    </div>
  )
}
