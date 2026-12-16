import { useEffect, useState } from 'react'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import {
  workPrUrls,
  workPrStatus,
  type WorkPrStatus,
  type WorkPrStatuses
} from '../../../../shared/work-items/pr-status'
import {
  boardVersions,
  gateLabel,
  reviewGateLabel,
  type BoardVersion
} from '../../../../shared/work-items/release-readiness'
import type { ReviewWindow } from '../../../../shared/work-items/data-review'
import type { DailyBrief } from '../../../../shared/work-items/daily-brief'
import { daysSinceRelease } from '../../../../shared/work-items/data-review'
import { BarChart3, ListChecks, ExternalLink, Pencil, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { releaseCalendarDay } from '../../../../shared/work-items/release-calendar'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { Action } from './work-board-actions'
import { reviewStatuses } from './WorkBoardDeliveryTab'
import { useBoardLabels } from './work-board-labels'
import { boardRpc, type Item } from './work-board-rpc'
import { trackProgress, activeStageNames, workStageIds } from './work-stage-labels'

function useReleaseDetails(summary: BoardVersion<Item>) {
  const [details, setDetails] = useState<Map<string, Item>>()
  const [failure, setFailure] = useState<{ row: BoardVersion<Item>; message: string }>()
  const needsDetails = summary.requirements.some(
    (item) => item.summaryOnly && details?.get(item.id)?.version !== item.version
  )
  useEffect(() => {
    if (!needsDetails) {
      return
    }
    let disposed = false
    // 按版本补齐历史项，不受左栏历史分页和筛选影响。
    const ids = new Set(summary.requirements.filter((i) => i.summaryOnly).map((i) => i.id))
    void boardRpc('list', {
      mode: 'summary',
      version: summary.version,
      historyLimit: summary.items.length
    }).then(
      ({ items }) => {
        if (!disposed) {
          setDetails(
            new Map(items.filter((i) => ids.has(i.id) && !i.summaryOnly).map((i) => [i.id, i]))
          )
          setFailure(undefined)
        }
      },
      (error) => {
        if (!disposed) {
          setFailure({ row: summary, message: String(error) })
        }
      }
    )
    return () => {
      disposed = true
    }
  }, [summary, needsDetails])
  if (needsDetails || !details || !summary.requirements.some((i) => i.summaryOnly)) {
    return { row: summary, error: failure?.row === summary ? failure.message : undefined }
  }
  const hydrated = summary.items.map((i) => (i.summaryOnly ? (details.get(i.id) ?? i) : i))
  const [row] = boardVersions(hydrated, summary.entry ? [summary.entry] : [])
  return { row }
}

export function WorkBoardReleaseReadiness({
  row: summary,
  openWork,
  viewVersion,
  editing,
  toggleEdit,
  editor,
  prs,
  dataReviewAcks,
  dataReviews,
  ackDataReview,
  runDataReview,
  runFactAudit,
  runPreReviewRegression
}: {
  row: BoardVersion<Item>
  prs: WorkPrStatuses
  dataReviewAcks: DailyBrief['dataReviewAcks']
  dataReviews: DailyBrief['dataReviews']
  ackDataReview: (version: string, window: ReviewWindow) => Promise<void>
  runDataReview: (version: string, window?: ReviewWindow) => Promise<void>
  runFactAudit: (version: string) => Promise<void>
  runPreReviewRegression: (version: string) => Promise<void>
  viewVersion: () => void
  editing: boolean
  toggleEdit: () => void
  editor: React.ReactNode
  openWork: (id: string) => void
}) {
  const t = useTranslate()
  const { row, error } = useReleaseDetails(summary)
  const { statuses } = useBoardLabels()
  const isPostRelease = daysSinceRelease(row.entry?.releaseDate, releaseCalendarDay()) >= 1
  const review =
    dataReviews.find((v) => v.version === row.version && v.dispatch) ??
    dataReviews.find((v) => v.version === row.version)
  function prLabel(pr?: WorkPrStatus) {
    if (!pr || pr.error) {
      return '—'
    }
    if (pr.state === 'MERGED') {
      return t('workBoard.sentinel.merged', 'Merged')
    }
    if (pr.state === 'CLOSED') {
      return t('auto.components.github.PRFilterSections.0fd3249e2e', 'Closed')
    }
    if (pr.ciState === 'failing') {
      return t('workBoard.sentinel.ciFailed', 'CI failed')
    }
    if (pr.reviewState === 'changes_requested') {
      return t('workBoard.sentinel.reviewChanges', 'Review changes requested')
    }
    return pr.ciState === 'pending'
      ? t('workBoard.sentinel.ciPending', 'CI running')
      : t('auto.components.github.PRFilterSections.d78b60b5c2', 'Open')
  }
  const verdicts = reviewStatuses(t)
  const decision = t('workBoard.calendar.awaitingDecision', 'Awaiting decision')
  const pullRequests = t('workBoard.delivery.pr', 'Pull requests')
  const riskLabel = t('workBoard.calendar.withRisk', 'With risks')
  const counts = [
    [t('workBoard.calendar.total', 'Total'), row.total],
    [statuses.done, row.done],
    [decision, row.decisions],
    [t('workBoard.calendar.reviewPassed', 'Review passed'), row.reviewed],
    [t('workBoard.calendar.withPr', 'With PRs'), row.withPr],
    [riskLabel, row.withRisks]
  ] as const
  return (
    <section id={`release-readiness-${row.version}`} className="grid gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-sm font-semibold">
          {row.entry?.label ?? row.label} ·{' '}
          {t('workBoard.calendar.readinessTitle', 'Release readiness overview')}
        </h5>
        <div className="flex flex-wrap gap-1">
          <Action
            size="xs"
            variant={isPostRelease ? 'outline' : 'default'}
            run={async () =>
              row.fact ? openWork(row.fact.id) : runFactAudit(row.label || row.version)
            }
          >
            <ShieldCheck />
            {t('workBoard.calendar.runFactAudit', 'Version FACT audit')} · {gateLabel(row.fact, t)}
          </Action>
          <Action
            size="xs"
            run={async () =>
              row.regression
                ? openWork(row.regression.id)
                : runPreReviewRegression(row.label || row.version)
            }
          >
            <ListChecks />
            {t('workBoard.calendar.preReviewRegression', 'Pre-submission regression')} ·{' '}
            {gateLabel(row.regression, t)}
          </Action>
          <Action
            size="xs"
            variant={isPostRelease ? 'default' : 'outline'}
            run={() => runDataReview(row.label || row.version, review?.window)}
          >
            <BarChart3 />
            {review?.dispatch
              ? t('workBoard.calendar.viewReview', 'View review')
              : t('workBoard.calendar.dataReview', 'Post-release data review')}{' '}
            · {reviewGateLabel(review, dataReviewAcks[row.version], t)}
          </Action>
          {review?.dispatch && (
            <Action size="xs" run={() => ackDataReview(review.label, review.window)}>
              {t('workBoard.calendar.observed', 'Mark observed')}
            </Action>
          )}
          <Button size="xs" variant="outline" onClick={viewVersion}>
            {t('workBoard.calendar.view', 'View in cockpit')}
          </Button>
          <Button size="xs" variant="ghost" aria-expanded={editing} onClick={toggleEdit}>
            <Pencil />
            {t('workBoard.calendar.editDates', 'Edit dates')}
          </Button>
        </div>
      </header>
      {editor}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {counts.map(([label, count]) => (
          <Badge
            key={label}
            variant={label === riskLabel && count > 0 ? 'warning' : 'compactOutline'}
          >
            {label} <strong className="tabular-nums">{count}</strong>
          </Badge>
        ))}
      </div>
      {!row.requirements.length ? (
        <p className="text-xs text-muted-foreground">
          {t('workBoard.calendar.noWork', 'No work items in this version.')}
        </p>
      ) : (
        <div className="scrollbar-sleek overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b text-2xs text-muted-foreground">
              <tr>
                {[
                  'Work',
                  t('workBoard.native.status', 'Status'),
                  t('workBoard.stages.label', 'Workflow stages'),
                  pullRequests,
                  t('workBoard.delivery.review', 'Cross-review'),
                  t('workBoard.delivery.risks', 'Risks')
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="py-1.5 pr-3 font-medium whitespace-nowrap last:pr-0"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {row.requirements.map((item) => {
                const stages = workStageIds(item)
                const progressed = stages.filter((id) =>
                  ['done', 'skipped'].includes(item.workflowStages[id]?.status)
                ).length
                const active = activeStageNames(item, t)
                const status = item.display?.status ?? item.status
                const urls = workPrUrls(item)
                const delivery = item.deliverySummary
                const risks = delivery?.risks ?? []
                return (
                  <tr
                    key={item.id}
                    className="relative hover:bg-accent hover:text-accent-foreground focus-within:bg-accent"
                  >
                    <td className="min-w-32 py-1 pr-3">
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => openWork(item.id)}
                        className="h-auto max-w-full justify-start text-left whitespace-normal after:absolute after:inset-0"
                      >
                        <span className="grid gap-0.5">
                          <span className="font-mono text-2xs text-muted-foreground">
                            {item.identifier}
                          </span>
                          <span>{item.title}</span>
                        </span>
                      </Button>
                    </td>
                    <td className="pr-3 whitespace-nowrap">
                      {needsWorkDecision(item) ? decision : statuses[status]}
                    </td>
                    <td className="pr-3 whitespace-nowrap">
                      {active && <span className="block max-w-60 whitespace-normal">{active}</span>}
                      <span className="tabular-nums text-muted-foreground">
                        {!stages.length
                          ? '—'
                          : item.workflowPreset === 'standard'
                            ? trackProgress(item, t)
                            : `${progressed}/${stages.length}`}
                      </span>
                    </td>
                    <td className="pr-3 whitespace-nowrap">
                      {urls.length
                        ? urls.map((url) => {
                            const pr = workPrStatus(url, prs)
                            const label = prLabel(pr)
                            const number = url.match(/\/pull\/(\d+)\/?(?:[?#].*)?$/)?.[1]
                            return (
                              <a
                                key={url}
                                href={url}
                                title={pr?.error ?? url}
                                className="relative z-10 flex w-fit items-center gap-0.5 whitespace-nowrap underline underline-offset-2"
                                onClick={(event) => {
                                  event.preventDefault()
                                  void openSystemHttpLink(url)
                                }}
                              >
                                {number ? `#${number}` : pullRequests}
                                <Badge
                                  variant={
                                    pr?.needsAttention
                                      ? 'urgent'
                                      : pr?.state === 'MERGED'
                                        ? 'merged'
                                        : 'compactOutline'
                                  }
                                >
                                  {label}
                                </Badge>
                                <ExternalLink className="size-3" />
                              </a>
                            )
                          })
                        : '—'}
                    </td>
                    <td className="max-w-48 py-1 pr-3">
                      {delivery?.reviewStatus ? verdicts[delivery.reviewStatus] : '—'}
                      {delivery?.reviewSummary && (
                        <span className="block break-words text-2xs text-muted-foreground">
                          {delivery.reviewSummary}
                        </span>
                      )}
                    </td>
                    <td
                      className={
                        risks.length
                          ? 'font-semibold whitespace-nowrap text-status-warning-text'
                          : 'whitespace-nowrap text-muted-foreground'
                      }
                    >
                      {risks.length ? (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              size="xs"
                              variant="link-underlined"
                              className="relative z-10"
                              aria-label={t(
                                'workBoard.finish.risks',
                                'Unresolved risks ({{count}})',
                                { count: risks.length }
                              )}
                              onClick={(event) => event.stopPropagation()}
                            >
                              {risks.length}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent
                            align="end"
                            className="w-80 max-w-[calc(100vw-2rem)]"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <div className="p-3">
                              <h4 className="mb-2 text-xs font-semibold">
                                {item.identifier} · {t('workBoard.delivery.risks', 'Risks')}
                              </h4>
                              <ol className="scrollbar-sleek max-h-60 list-decimal space-y-1.5 overflow-y-auto pl-4 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                                {risks.map((risk) => (
                                  <li key={risk}>{risk}</li>
                                ))}
                              </ol>
                            </div>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        0
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
