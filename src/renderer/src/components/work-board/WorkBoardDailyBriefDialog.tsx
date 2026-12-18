import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { workDocUpdates } from '../../../../shared/work-items/doc-watch'
import { docReasons } from '../../../../shared/work-items/doc-watch-labels'
import type { BoardData } from './WorkBoardPage'
import { trackBoardUsage, type Item } from './work-board-rpc'
import type { ReviewWindow } from '../../../../shared/work-items/data-review'
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  ChevronRight,
  CircleCheck,
  Copy,
  FileDiff,
  Flag,
  ListChecks,
  TriangleAlert
} from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  formatDailyBriefMarkdown,
  type DailyBrief
} from '../../../../shared/work-items/daily-brief'
import { Action, BoardDialog, updateBoardItem } from './work-board-actions'
import { milestoneLabels } from './work-board-release-calendar'

export function DocumentReturn({ close }: { close?: () => void }) {
  const t = useTranslate()
  return (
    close && (
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
        {t('workFirst.documentsChanged', 'Updates')}
        <Button size="xs" variant="ghost" onClick={close}>
          <ArrowLeft />
          {t('workBoard.docWatch.return', 'Back to list')}
        </Button>
      </div>
    )
  )
}

function BriefSection({
  icon,
  title,
  count,
  children
}: {
  icon: ReactNode
  title: string
  count: number
  children: ReactNode
}) {
  if (!count) {
    return null
  }
  return (
    <section className="min-w-0 rounded-md border bg-card p-3">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title}
        <Badge variant="compactMuted">{count}</Badge>
      </h3>
      {children}
    </section>
  )
}

export function WorkBoardDailyBriefDialog({
  brief,
  waitingList,
  runDataReview,
  ackDataReview,
  close,
  viewVersion,
  openWork,
  data,
  refresh,
  openSchedule,
  docsOnly,
  sourceError
}: {
  docsOnly: boolean
  sourceError?: string
  runDataReview: (version: string, window: ReviewWindow) => Promise<void>
  ackDataReview: (version: string, window: ReviewWindow) => Promise<void>
  waitingList: ReactNode
  brief: DailyBrief
  close: () => void
  viewVersion: (version: string) => void
  openWork: (id: string) => void
  data: BoardData
  refresh: () => Promise<void>
  openSchedule: () => void
}) {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const docsTitle = t('workBoard.docWatch.title', 'PRD / Figma updates')
  const docItems = docsOnly ? brief.allDocUpdates : brief.docUpdates
  const documents = (
    <ul className="divide-y">
      {docItems.map((item) => {
        const reasons = docReasons(workDocUpdates(item, data.docWatch), t)
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => openWork(item.id)}
              className="flex w-full min-w-0 items-center gap-2 rounded-sm px-1 py-2 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid min-w-0 flex-1 gap-1 break-words">
                <span className="font-medium">
                  <span className="mr-1.5 font-mono text-muted-foreground">{item.identifier}</span>
                  {item.title}
                </span>
                <span className="flex items-start gap-1">
                  <FileDiff className="size-3.5 shrink-0 text-status-warning" aria-hidden />
                  {reasons.join(' · ')}
                </span>
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </li>
        )
      })}
    </ul>
  )
  if (docsOnly) {
    return (
      <BoardDialog
        title={docsTitle}
        description={t('workBoard.schedule.allVersions', 'All versions')}
        close={close}
      >
        {sourceError && (
          <p role="alert" className="text-sm text-destructive">
            {sourceError}
          </p>
        )}
        {documents}
      </BoardDialog>
    )
  }
  const milestones = milestoneLabels(t)
  const reasons = {
    ci: t('workBoard.sentinel.ciFailed', 'CI failed'),
    review: t('workBoard.sentinel.reviewChanges', 'Review changes requested'),
    waiting: t('workBoard.native.waitingReply', 'Awaiting reply')
  }
  const changes = brief.scheduleChanges
  const workRow = (item: DailyBrief['readyToFinish'][number], label?: string, target?: Item) => (
    <li key={item.id} className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => openWork(item.id)}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-sm py-2 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="mr-1.5 font-mono text-muted-foreground">{item.identifier}</span>
          {item.title}
        </span>
        {label && <Badge variant="warning">{label}</Badge>}
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {target && (
        <span onClick={(event) => event.stopPropagation()}>
          <Action
            size="xs"
            disabled={data.spaces.some(
              (space) => space.id === target.workspaceId && space.archivedAt
            )}
            run={() => updateBoardItem(target, { status: 'done' }, t, refresh, data.prs, confirm)}
          >
            {t('workBoard.native.confirmDone', 'Confirm completion')}
          </Action>
        </span>
      )}
    </li>
  )
  return (
    <BoardDialog
      width="calendar"
      title={t('workBoard.brief.title', 'Today’s focus')}
      description={brief.today}
      close={close}
      footer={
        <Action
          variant="default"
          run={async () => {
            await window.api.ui.writeClipboardText(formatDailyBriefMarkdown(brief))
            trackBoardUsage('copyBrief')
            toast.success(t('workBoard.brief.copied', 'Daily brief copied'))
          }}
        >
          <Copy />
          {t('workBoard.brief.copy', 'Copy daily brief')}
        </Action>
      }
    >
      {waitingList}
      {sourceError && (
        <p role="alert" className="text-sm text-destructive">
          {sourceError}
        </p>
      )}
      {!brief.totalFocusCount && !sourceError ? (
        <div className="flex flex-col items-center gap-3 py-8 text-sm">
          <CircleCheck className="size-6 text-status-success" />
          {t('workBoard.brief.empty', 'All clear. No urgent blockers today.')}
        </div>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 [&>section:only-child]:col-span-full">
          {brief.dataReviews.length > 0 && (
            <BriefSection
              icon={<BarChart3 className="size-4" />}
              title={t('workBoard.calendar.observations', 'Post-release observations')}
              count={brief.dataReviews.length}
            >
              <ul className="divide-y">
                {brief.dataReviews.map((v) => (
                  <li
                    key={v.version + v.window}
                    className="flex flex-wrap items-center gap-2 py-1.5"
                  >
                    <span className="text-sm font-medium">{v.label}</span>
                    <Badge variant="compactMuted">
                      {t('workBoard.calendar.reviewWindow', 'Day {{day}} review', {
                        day: v.window.slice(1)
                      })}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {v.dispatch
                        ? t('workBoard.calendar.reviewRunning', 'Review in progress')
                        : t('workBoard.calendar.daysLive', '{{days}} days since release', {
                            days: v.days
                          })}
                    </span>
                    <Action
                      size="xs"
                      variant="default"
                      run={async () =>
                        v.dispatch ? openWork(v.dispatch.workId) : runDataReview(v.label, v.window)
                      }
                    >
                      {v.dispatch
                        ? t('workBoard.calendar.viewReview', 'View review')
                        : t('workBoard.calendar.startReview', 'Start review')}
                    </Action>
                    <Action
                      size="xs"
                      variant="outline"
                      run={() => ackDataReview(v.label, v.window)}
                    >
                      {t('workBoard.calendar.observed', 'Mark observed')}
                    </Action>
                  </li>
                ))}
              </ul>
            </BriefSection>
          )}
          <BriefSection
            icon={<CalendarClock className="size-4" />}
            title={t('workBoard.brief.versions', 'Upcoming releases')}
            count={brief.urgentVersions.length}
          >
            <ul className="divide-y">
              {brief.urgentVersions.map((v) => (
                <li key={v.version} className="space-y-1 py-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {v.label}
                    <Badge variant="warning">
                      {milestones[v.milestone]} · {v.date}
                    </Badge>
                    {v.days < 0 && (
                      <Badge variant="warning">
                        {t('workBoard.brief.overdue', '{{days}} days overdue', { days: -v.days })}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('workBoard.calendar.completed', '{{done}} / {{total}} completed', {
                      done: v.done,
                      total: v.total
                    })}
                    {v.completionRate !== null && ` (${v.completionRate}%)`} ·{' '}
                    {t('workBoard.calendar.decisions', 'Awaiting decision: {{count}}', {
                      count: v.decisions
                    })}
                  </p>
                  <Button size="xs" variant="outline" onClick={() => viewVersion(v.version)}>
                    {t('workBoard.calendar.view', 'View in cockpit')}
                    <ChevronRight />
                  </Button>
                </li>
              ))}
            </ul>
          </BriefSection>
          {!!brief.decisionRows.length && (
            <BriefSection
              icon={<ChevronRight className="size-4" />}
              title={t('workBoard.calendar.awaitingDecision', 'Awaiting decision')}
              count={brief.decisionRows.length}
            >
              <ul className="divide-y">{brief.decisionRows.map((i) => workRow(i))}</ul>
            </BriefSection>
          )}
          {!!brief.docUpdates.length && (
            <BriefSection
              icon={<Flag className="size-4" />}
              title={docsTitle}
              count={brief.docUpdates.length}
            >
              {documents}
            </BriefSection>
          )}
          <BriefSection
            icon={<TriangleAlert className="size-4 text-status-warning" />}
            title={t('workBoard.brief.blockers', 'Priority blockers')}
            count={brief.prBlockers.length}
          >
            <ul className="divide-y">
              {brief.prBlockers.map(({ item, reason }) => workRow(item, reasons[reason]))}
            </ul>
          </BriefSection>
          <BriefSection
            icon={<Flag className="size-4" />}
            title={t('workBoard.brief.schedule', 'Schedule changes')}
            count={changes.count}
          >
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded-sm py-2 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={openSchedule}
            >
              {t(
                'workBoard.brief.diff',
                '{{added}} added · {{moved}} rescheduled · {{updated}} updated',
                changes
              )}
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </BriefSection>
          <BriefSection
            icon={<ListChecks className="size-4" />}
            title={t('workBoard.brief.ready', 'Ready to finish')}
            count={brief.readyToFinish.length}
          >
            <ul className="divide-y">
              {brief.readyToFinish.map((item) =>
                workRow(
                  item,
                  undefined,
                  data.snapshot.items.find((row) => row.id === item.id)
                )
              )}
            </ul>
          </BriefSection>
        </div>
      )}
    </BoardDialog>
  )
}
