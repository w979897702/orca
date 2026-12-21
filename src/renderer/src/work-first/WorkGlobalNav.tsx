import { useReleaseEnabled } from '@/components/work-board/work-board-release-calendar'
import { createPortal } from 'react-dom'
import { useWorkShell } from './WorkFirstShell'
import { Button } from '@/components/ui/button'
import { Calendar, GitPullRequest, Sparkles } from 'lucide-react'
import { withBoardUsage } from '@/components/work-board/work-board-rpc'
import { useTranslate } from '@/i18n/use-translate'
import { InboxButton } from './WorkInbox'

export function WorkGlobalNav({
  setHeader,
  view,
  count,
  focusCount,
  scheduleCount,
  loaded,
  showList,
  openPrs,
  openReleases,
  openBrief
}: {
  setHeader: (node: HTMLDivElement | null) => void
  view: string
  count: number
  focusCount: number
  scheduleCount: number
  loaded: boolean
  showList: () => void
  openPrs: () => void
  openReleases: () => void
  openBrief: () => void
}) {
  const releaseEnabled = useReleaseEnabled()
  const t = useTranslate()
  const { topBar } = useWorkShell()
  return (
    topBar &&
    createPortal(
      <header data-work-header="" className="flex min-w-0 shrink-0 items-center">
        <div ref={setHeader} className="flex min-w-0 flex-1 items-center gap-2">
          {view === 'prs' && (
            <h1 className="truncate font-semibold">
              {t('workBoard.myPrs.title', 'My open PRs')} · {count}
            </h1>
          )}
          {releaseEnabled && view === 'calendar' && (
            <>
              <h1 className="truncate font-semibold">
                {t('workBoard.toolbar.releases', 'Releases')}
              </h1>
              <Button variant="ghost" size="sm" onClick={showList}>
                {t('workFirst.back', 'Return to Task Center')}
              </Button>
            </>
          )}
        </div>
        <nav
          data-work-global={view}
          className="ml-auto flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums"
        >
          <InboxButton
            label={t('workBoard.myPrs.nav', 'My PRs')}
            pressed={view === 'prs'}
            onClick={view === 'prs' ? showList : openPrs}
          >
            <GitPullRequest />
            {count || null}
          </InboxButton>
          {releaseEnabled && (
            <InboxButton
              label={`${t('workFirst.calendar', 'Release calendar')} (${scheduleCount})`}
              pressed={view === 'calendar'}
              onClick={
                view === 'calendar'
                  ? withBoardUsage('cockpit', showList)
                  : withBoardUsage('releases', openReleases)
              }
            >
              <Calendar />
            </InboxButton>
          )}
          <InboxButton
            label={t('workBoard.brief.title', 'Today’s focus')}
            disabled={!loaded}
            onClick={withBoardUsage('brief', openBrief)}
          >
            <Sparkles />
            {focusCount}
          </InboxButton>
        </nav>
      </header>,
      topBar
    )
  )
}
