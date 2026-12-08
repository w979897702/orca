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
  Undo2
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { workflowStageIds } from '../../../../shared/work-items/workflow-stages'
import type {
  WorkDeliverySummary,
  DeliveryReviewStatus
} from '../../../../shared/work-items/workflow-delivery'
import { Action, FieldSelect, updateBoardItem } from './work-board-actions'
import { boardRpc, type Item, type Workspace } from './work-board-rpc'
import { workStageLabels } from './work-stage-labels'

const summaryFields = ['prUrls', 'reviewSummary', 'uiSummary', 'trackingSummary', 'risks'] as const

function deliveryLabels(t: Translate) {
  return {
    prUrls: t('workBoard.delivery.pr', 'Pull requests'),
    reviewSummary: t('workBoard.delivery.review', 'Cross-review'),
    uiSummary: t('workBoard.stages.uiAcceptance', 'UI acceptance'),
    trackingSummary: t('workBoard.stages.trackingVerify', 'Tracking verification'),
    risks: t('workBoard.delivery.risks', 'Risks')
  }
}

export function reviewStatuses(t: Translate) {
  return {
    pending: t('workBoard.delivery.pending', 'Pending review'),
    passed: t('workBoard.delivery.passed', 'Passed'),
    changes_requested: t('workBoard.delivery.changes', 'Changes requested'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  } satisfies Record<DeliveryReviewStatus, string>
}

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

function DeliveryEditor({
  item,
  close,
  refresh
}: {
  item: Item
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [initial] = useState(() => {
    const d = item.deliverySummary
    return {
      prUrls: d?.prUrls?.join('\n') ?? '',
      reviewStatus: d?.reviewStatus ?? 'pending',
      reviewSummary: d?.reviewSummary ?? '',
      uiSummary: d?.uiSummary ?? '',
      trackingSummary: d?.trackingSummary ?? '',
      risks: d?.risks?.join('\n') ?? ''
    }
  })
  const [draft, setDraft] = useState(initial)
  const fields = deliveryLabels(t)
  const lines = (value: string) => [
    ...new Set(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ]
  const urlsValid = lines(draft.prUrls).every(
    (url) => /^https?:\/\//i.test(url) && URL.canParse(url)
  )
  async function save() {
    const patch: WorkDeliverySummary = Object.fromEntries(
      summaryFields
        .filter((key) => draft[key] !== initial[key])
        .map((key) => [key, key === 'prUrls' || key === 'risks' ? lines(draft[key]) : draft[key]])
    )
    if (draft.reviewStatus !== initial.reviewStatus || !item.deliverySummary?.reviewStatus) {
      patch.reviewStatus = draft.reviewStatus
    }
    if (Object.keys(patch).length) {
      await boardRpc('delivery.set', { id: item.id, ...patch })
    }
    await refresh()
    close()
  }
  return (
    <div className="grid gap-2">
      <FieldSelect
        label={t('workBoard.delivery.verdict', 'Review status')}
        value={draft.reviewStatus}
        options={reviewStatuses(t)}
        change={(reviewStatus) => setDraft({ ...draft, reviewStatus })}
      />
      {summaryFields.map((key) => (
        <label key={key} className="grid gap-1 text-xs">
          {fields[key]}
          <Textarea
            className="min-h-12"
            rows={2}
            value={draft[key]}
            aria-invalid={key === 'prUrls' && !urlsValid}
            placeholder={
              key === 'prUrls' || key === 'risks'
                ? t('workBoard.delivery.onePerLine', 'One per line')
                : undefined
            }
            onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
          />
        </label>
      ))}
      {!urlsValid && (
        <p role="alert" className="text-xs text-destructive">
          {t('workBoard.delivery.invalidUrl', 'Use an HTTP or HTTPS URL for each pull request.')}
        </p>
      )}
      <div className="flex justify-end gap-1">
        <Button size="xs" variant="ghost" onClick={close}>
          {t('workBoard.native.cancelDialog', 'Cancel')}
        </Button>
        <Action size="xs" variant="default" disabled={!urlsValid} run={save}>
          {t('workBoard.native.save', 'Save')}
        </Action>
      </div>
    </div>
  )
}

export function WorkBoardDeliveryTab({
  item,
  workspace,
  refresh
}: {
  item: Item
  workspace?: Workspace
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const stageLabels = workStageLabels(t, item.workflowPreset)
  const stages = workflowStageIds[item.workflowPreset]
  const statuses = {
    idle: [Circle, t('workBoard.stages.idle', 'Not started')],
    done: [CircleCheck, t('workBoard.native.done', 'Done')],
    skipped: [CircleMinus, t('workBoard.stages.skipped', 'Skipped')],
    in_progress: [CircleDot, t('workBoard.native.inProgress', 'In progress')]
  } as const
  const fields = deliveryLabels(t)
  const summary = item.deliverySummary
  const ended = ['done', 'canceled'].includes(item.status)
  const footer = useRef<HTMLElement>(null)
  useKeepFloatingTerminalTriggerClear(footer, !ended)
  const verdict = summary?.reviewStatus ?? 'pending'
  const heading = 'mb-2 text-xs font-semibold'
  const updateStatus = async (status: 'done' | 'in_progress') => {
    await updateBoardItem(item, { status }, t, refresh)
  }
  return (
    <div className="grid divide-y text-xs">
      <section className="pb-3">
        <h3 className={heading}>{t('workBoard.delivery.stages', 'Stage checklist')}</h3>
        <ul className="grid grid-cols-2 gap-x-2 gap-y-1.5">
          {stages.map((stage) => {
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
              {summary?.prUrls?.length
                ? summary.prUrls.map((url) => (
                    <a
                      className="block break-all underline underline-offset-2"
                      key={url}
                      href={url}
                      onClick={(e) => {
                        e.preventDefault()
                        void openSystemHttpLink(url)
                      }}
                    >
                      {url} <ExternalLink aria-hidden className="inline size-3" />
                    </a>
                  ))
                : '—'}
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
