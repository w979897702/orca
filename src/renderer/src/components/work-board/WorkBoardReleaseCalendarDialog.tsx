import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { workSessionKey } from '../../../../shared/work-items/work-board-session'
import { BoardDialog } from './work-board-actions'
import { boardRpc } from './work-board-rpc'
import { WorkBoardReleaseScheduleTab } from './WorkBoardReleaseScheduleTab'
import { ReleaseTimeline, type CalendarProps } from './WorkBoardReleaseTimeline'
import type { useScheduleSentinel } from './work-board-sentinels'

export function WorkBoardReleaseCalendarDialog({
  close,
  refresh,
  schedule,
  initialTab,
  focusSession,
  ...calendar
}: Omit<CalendarProps, 'runFactAudit'> & {
  focusSession: (id: string, key: string) => void
  initialTab: 'timeline' | 'schedule'
  schedule: ReturnType<typeof useScheduleSentinel>
  close: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  return (
    <BoardDialog
      width="calendar"
      title={t('workBoard.calendar.title', 'Release calendar')}
      close={close}
    >
      <Tabs defaultValue={initialTab}>
        <TabsList size="segmented">
          <TabsTrigger value="timeline">
            {t('workBoard.calendar.timeline', 'Release timeline')}
          </TabsTrigger>
          <TabsTrigger value="schedule">
            {t('workBoard.schedule.tab', 'Feishu schedule import')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <ReleaseTimeline
            {...calendar}
            runFactAudit={async (version) => {
              const { workId, session } = await boardRpc('runFactAudit', { version })
              await refresh()
              calendar.viewVersion(null, workId)
              focusSession(workId, workSessionKey(session))
            }}
          />
        </TabsContent>
        <TabsContent value="schedule">
          <WorkBoardReleaseScheduleTab
            schedule={schedule}
            refresh={refresh}
            openWork={(id) => calendar.viewVersion(null, id)}
          />
        </TabsContent>
      </Tabs>
    </BoardDialog>
  )
}
