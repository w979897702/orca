import { BarChart3, ListChecks, ExternalLink, Plus, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { BoardVersion } from '../../../../shared/work-items/release-readiness'
import { reviewWindowLabel, reviewWindows } from '../../../../shared/work-items/data-review'
import type { DailyBrief } from '../../../../shared/work-items/daily-brief'
import { releaseProgress, releaseStages } from '../../../../shared/work-items/release-workflow'
import { Action } from './work-board-actions'
import { workStageLabels } from './work-stage-labels'
import type { VersionReviewActions } from './version-review-actions'
import type { Item } from './work-board-rpc'

export type ReleaseActions<Row = BoardVersion<Item>> = VersionReviewActions & {
  row: Row
  openWork: (id: string) => void
  dataReviewAcks: DailyBrief['dataReviewAcks']
  dataReviews: DailyBrief['dataReviews']
}
export function ReleaseWorkActions({
  row,
  openWork,
  createRelease,
  runDataReview,
  runFactAudit,
  runPreReviewRegression,
  dataReviews,
  dataReviewAcks,
  ackDataReview
}: ReleaseActions<DailyBrief['versions'][number]>) {
  const t = useTranslate()
  const labels = workStageLabels(t, 'release')
  const title = t('workBoard.native.presetRelease', 'Release management')
  const release = row.release
  const reviews = dataReviews.filter((v) => v.version === row.version)
  const stageStates = {
    idle: t('workBoard.stages.idle', 'Not started'),
    done: t('workBoard.native.done', 'Done'),
    in_progress: t('workBoard.native.inProgress', 'In progress'),
    skipped: t('workBoard.stages.skipped', 'Skipped')
  }
  return (
    <div className="grid gap-2 rounded-xl border bg-card p-3 text-card-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="text-sm font-semibold">{title}</h5>
        <span className="text-xs text-muted-foreground tabular-nums">
          {releaseProgress(release?.workflowStages)}
        </span>
        {release ? (
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto max-w-full"
            aria-label={[
              t('workBoard.brief.openRelease', 'Open release Work'),
              release.identifier,
              release.title
            ].join(' · ')}
            onClick={() => openWork(release.id)}
          >
            <span className="truncate">
              {release.identifier} · {release.title}
            </span>
            <ExternalLink />
          </Button>
        ) : (
          <Action
            className="ml-auto"
            size="xs"
            variant="outline"
            run={async () => {
              const item = await createRelease(row.label)
              openWork(item.id)
            }}
          >
            <Plus />
            {t('workBoard.brief.createReleaseWork', 'Create release Work')}
          </Action>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {releaseStages.map((stage) => {
          const window = reviewWindows.find((value) => stage === `data_review_${value}`)
          const due = reviews.find((v) => v.window === window)
          const observed = window && dataReviewAcks[row.version]?.[window]
          const state = release?.workflowStages?.[stage]?.status ?? 'idle'
          const Icon = window ? BarChart3 : stage === 'fact_audit' ? ShieldCheck : ListChecks
          return (
            <Action
              key={stage}
              size="sm"
              variant={due && !due.dispatch ? 'default' : 'outline'}
              run={() =>
                window
                  ? runDataReview(row.label, window)
                  : stage === 'fact_audit'
                    ? runFactAudit(row.label)
                    : runPreReviewRegression(row.label)
              }
            >
              <Icon />
              {labels[stage]}
              {state !== 'idle' && <span className="text-2xs">{stageStates[state]}</span>}
              {observed && (
                <span className="text-2xs">{t('workBoard.sentinel.seen', 'Observed')}</span>
              )}
            </Action>
          )
        })}
      </div>
      {reviews.map((v) => (
        <div
          key={v.window}
          className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
        >
          <span>
            {reviewWindowLabel(v.window)} ·{' '}
            {v.dispatch
              ? t('workBoard.calendar.reviewRunning', 'Review in progress')
              : t('workBoard.sentinel.due', 'Due')}
          </span>
          <Action size="xs" variant="ghost" run={() => ackDataReview(v.label, v.window)}>
            {t('workBoard.calendar.observed', 'Mark observed')}
          </Action>
        </div>
      ))}
      {!!row.legacy.length && (
        <div className="flex flex-wrap items-center gap-1 border-t pt-2 text-xs text-muted-foreground">
          {t('workBoard.native.history', 'History')}
          {row.legacy.map((work) => (
            <Button
              key={work.id}
              size="xs"
              variant="ghost"
              className="max-w-full"
              onClick={() => openWork(work.id)}
            >
              <span className="truncate">
                {work.identifier} · {work.title}
              </span>
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
