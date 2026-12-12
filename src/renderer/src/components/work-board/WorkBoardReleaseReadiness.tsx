import type { ReviewWindow } from '../../../../shared/work-items/data-review'
import type { DailyBrief } from '../../../../shared/work-items/daily-brief'
import { daysSinceRelease } from '../../../../shared/work-items/data-review'
import { BarChart3, ListChecks, ExternalLink, Pencil, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { releaseCalendarDay } from '../../../../shared/work-items/release-calendar'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'
import { workflowStageIds } from '../../../../shared/work-items/workflow-stages'
import { needsWorkDecision } from '../../../../shared/work-items/work-board-decisions'
import { Action } from './work-board-actions'
import { reviewStatuses } from './WorkBoardDeliveryTab'
import { useBoardLabels } from './work-board-labels'
import type { Item } from './work-board-rpc'
import { currentWorkStage, workStageLabels } from './work-stage-labels'

export function WorkBoardReleaseReadiness({
  row,
  openWork,
  viewVersion,
  editing,
  toggleEdit,
  editor,
  dataReviews,
  ackDataReview,
  runDataReview,
  runFactAudit,
  runPreReviewRegression
}: {
  row: BoardVersion<Item>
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
  const { statuses } = useBoardLabels()
  const isPostRelease = daysSinceRelease(row.entry?.releaseDate, releaseCalendarDay()) >= 1
  const review = dataReviews.find((v) => v.version === row.version)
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
            run={() => runFactAudit(row.label || row.version)}
          >
            <ShieldCheck />
            {t('workBoard.calendar.runFactAudit', 'Version FACT audit')}
          </Action>
          <Action size="xs" run={() => runPreReviewRegression(row.label || row.version)}>
            <ListChecks />
            {t('workBoard.calendar.preReviewRegression', 'Pre-submission regression')}
          </Action>
          <Action
            size="xs"
            variant={isPostRelease ? 'default' : 'outline'}
            run={() => runDataReview(row.label || row.version, review?.window)}
          >
            <BarChart3 />
            {review?.dispatch
              ? t('workBoard.calendar.viewReview', 'View review')
              : t('workBoard.calendar.dataReview', 'Post-release data review')}
          </Action>
          {review?.dispatch && (
            <Action size="xs" run={() => ackDataReview(review.version, review.window)}>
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
      {!row.items.length ? (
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
              {row.items.map((item) => {
                const stages = workflowStageIds[item.workflowPreset]
                const progressed = stages.filter((id) =>
                  ['done', 'skipped'].includes(item.workflowStages[id]?.status)
                ).length
                const active = currentWorkStage(item)
                const status = item.display?.status ?? item.status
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
                      {active && (
                        <span className="block">
                          {workStageLabels(t, item.workflowPreset)[active]}
                        </span>
                      )}
                      <span className="tabular-nums text-muted-foreground">
                        {progressed}/{stages.length}
                      </span>
                    </td>
                    <td className="pr-3 whitespace-nowrap">
                      {delivery?.prUrls?.length
                        ? delivery.prUrls.map((url) => {
                            const number = url.match(/\/pull\/(\d+)\/?(?:[?#].*)?$/)?.[1]
                            return (
                              <a
                                key={url}
                                href={url}
                                title={url}
                                className="relative z-10 flex w-fit items-center gap-0.5 whitespace-nowrap underline underline-offset-2"
                                onClick={(event) => {
                                  event.preventDefault()
                                  void openSystemHttpLink(url)
                                }}
                              >
                                {number ? `#${number}` : pullRequests}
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
                      {risks.length}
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
