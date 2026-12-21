import { useReleaseEnabled, useWorkVersionLabel } from './work-board-release-calendar'
import { WorkBoardCommandStatus } from './WorkBoardCommandStatus'
import type { WorkPrStatuses } from '../../../../shared/work-items/pr-status'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { normalizeVersionKey } from '../../../../shared/work-items/release-calendar'
import {
  workSessionKey,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'
import type { commandOverview } from './work-board-command-items'

function WaitingVersion({ groupName }: { groupName: string | null }) {
  const label = useWorkVersionLabel(groupName)
  return label ? <>{label} </> : null
}

export function WorkWaitingList({
  rows,
  prs,
  version,
  closeBrief,
  focus
}: {
  prs?: WorkPrStatuses
  rows: ReturnType<typeof commandOverview>['waitingRows']
  version: string | null
  closeBrief: (open: boolean) => void
  focus: (id: string, key: string, target: WorkBoardSession) => void
}) {
  const t = useTranslate()
  const releaseEnabled = useReleaseEnabled()
  if (!rows.length) {
    return null
  }
  const other =
    releaseEnabled && version
      ? rows.filter(({ item }) => item.groupName && normalizeVersionKey(item.groupName) !== version)
          .length
      : 0
  return (
    <section className="mb-3 min-w-0">
      <h3 className="flex flex-wrap items-baseline justify-between gap-1 py-1 pr-2 pl-6.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase tabular-nums">
        {t('workBoard.reply.title', 'Waiting for you')}
        {other > 0 && (
          <span className="text-2xs font-normal text-muted-foreground">
            {t('workBoard.reply.outside', 'Other versions: {{total}}', { total: other })}
          </span>
        )}
        <span className="ml-auto font-normal tabular-nums">{rows.length}</span>
      </h3>
      {rows.map(({ item, prompt, pinned }) => {
        const title = prompt.title || prompt.sessionId.slice(0, 8)
        return (
          <Button
            key={prompt.paneKey}
            data-work-waiting=""
            variant="ghost-inset"
            size="menu"
            className="h-auto w-full min-w-0 text-left"
            onClick={() => {
              closeBrief(false)
              focus(item.id, workSessionKey(prompt), { ...prompt, title })
            }}
          >
            <span className="relative flex w-full min-w-0 flex-col gap-0.5 pl-4.5 font-normal">
              {prs && (
                <span className="absolute top-1 left-0 flex size-3 items-center justify-center">
                  <WorkBoardCommandStatus item={item} prs={prs} />
                </span>
              )}
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-[13px] leading-5 font-medium">{item.title}</span>
                <span className="ml-auto max-w-1/2 truncate text-2xs text-muted-foreground">
                  {pinned ? (
                    <>{t('workBoard.cockpit.pinned', 'Pinned')} </>
                  ) : (
                    <WaitingVersion groupName={item.groupName} />
                  )}
                  {title}
                </span>
              </span>
              <span className="truncate text-xs leading-4 text-muted-foreground">
                {prompt.summary || t('workBoard.native.waitingReply', 'Awaiting reply')}
              </span>
            </span>
          </Button>
        )
      })}
    </section>
  )
}
