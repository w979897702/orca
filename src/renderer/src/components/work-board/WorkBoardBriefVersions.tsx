import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { DailyBrief } from '../../../../shared/work-items/daily-brief'
import { releaseProgress } from '../../../../shared/work-items/release-workflow'
import { ReleaseWorkActions, type ReleaseActions } from './ReleaseWorkActions'
import { BoardDialog } from './work-board-actions'
import { milestoneLabels } from './work-board-release-calendar'

export function WorkBoardBriefVersions({
  brief,
  viewVersion,
  ...actions
}: Omit<ReleaseActions, 'row' | 'dataReviews' | 'dataReviewAcks'> & {
  brief: DailyBrief
  viewVersion: (version: string) => void
}) {
  const t = useTranslate()
  const [version, setVersion] = useState<string>()
  const milestones = milestoneLabels(t)
  const selected = brief.urgentVersions.find((v) => v.version === version)
  const row = brief.versions.find((r) => r.version === version)
  function progress(v: DailyBrief['urgentVersions'][number]) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="warning">
          {milestones[v.milestone]} · {v.date}
        </Badge>
        {v.days < 0 && (
          <Badge variant="warning">
            {t('workBoard.brief.overdue', '{{days}} days overdue', { days: -v.days })}
          </Badge>
        )}
        <span>
          {t('workBoard.calendar.completed', '{{done}} / {{total}} completed', {
            done: v.done,
            total: v.total
          })}
          {v.completionRate !== null && ` (${v.completionRate}%)`}
        </span>
        {t('workBoard.calendar.decisions', 'Awaiting decision: {{count}}', { count: v.decisions })}
      </span>
    )
  }
  return (
    <>
      <ul className="divide-y">
        {brief.urgentVersions.map((v) => {
          const release = brief.versions.find((r) => r.version === v.version)?.release
          return (
            <li key={v.version}>
              <Button
                variant="ghost-inset"
                size="menu"
                className="h-auto w-full flex-col items-stretch whitespace-normal text-left"
                onClick={() => setVersion(v.version)}
              >
                <span className="flex flex-wrap items-center gap-2">
                  {v.label}
                  <span className="ml-auto inline-flex items-center gap-1 text-xs">
                    {t('workBoard.native.presetRelease', 'Release management')} ·{' '}
                    {releaseProgress(release?.workflowStages)}
                    <ChevronRight />
                  </span>
                </span>
                {progress(v)}
              </Button>
            </li>
          )
        })}
      </ul>
      {selected && row && (
        <BoardDialog
          title={selected.label}
          description={
            row.release
              ? undefined
              : t(
                  'workBoard.brief.createRelease',
                  'Creating the release Work starts no stages. Starting a stage also creates the Work if needed.'
                )
          }
          close={() => setVersion(undefined)}
          footer={
            <Button variant="ghost" size="sm" onClick={() => viewVersion(selected.version)}>
              {t('workBoard.brief.filterVersion', 'Filter the workbench by this version')}
            </Button>
          }
        >
          {progress(selected)}
          <ReleaseWorkActions
            row={row}
            {...actions}
            dataReviews={brief.dataReviews}
            dataReviewAcks={brief.dataReviewAcks}
          />
        </BoardDialog>
      )}
    </>
  )
}
