import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { normalizeVersionKey } from '../../../../shared/work-items/release-calendar'
import {
  workSessionKey,
  type WorkBoardSession
} from '../../../../shared/work-items/work-board-session'
import type { commandOverview } from './work-board-command-items'

export function WorkWaitingList({
  rows,
  version,
  closeBrief,
  focus
}: {
  rows: ReturnType<typeof commandOverview>['waitingRows']
  version: string | null
  closeBrief: (open: boolean) => void
  focus: (id: string, key: string, target: WorkBoardSession) => void
}) {
  const t = useTranslate()
  if (!rows.length) {
    return null
  }
  const other = version
    ? rows.filter(({ item }) => item.groupName && normalizeVersionKey(item.groupName) !== version)
        .length
    : 0
  return (
    <section className="mb-2 min-w-0 border-b pb-2">
      <h3 className="flex flex-wrap items-baseline justify-between gap-1 px-2 py-1 text-xs font-semibold">
        {t('workBoard.reply.title', 'Waiting for you ({{total}})', { total: rows.length })}
        {other > 0 && (
          <span className="text-2xs font-normal text-muted-foreground">
            {t('workBoard.reply.outside', 'Other versions: {{total}}', { total: other })}
          </span>
        )}
      </h3>
      {rows.map(({ item, prompt, pinned }) => {
        const title = prompt.title || prompt.sessionId.slice(0, 8)
        return (
          <Button
            key={prompt.paneKey}
            variant="ghost"
            size="menu"
            className="h-auto w-full min-w-0 text-left"
            onClick={() => {
              closeBrief(false)
              focus(item.id, workSessionKey(prompt), { ...prompt, title })
            }}
          >
            <span className="flex w-full min-w-0 flex-col gap-0.5 font-normal">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-sm font-medium">{item.title}</span>
                <span className="ml-auto max-w-1/2 truncate text-2xs text-muted-foreground">
                  {pinned ? t('workBoard.cockpit.pinned', 'Pinned') : item.groupName} {title}
                </span>
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {prompt.summary || t('workBoard.native.waitingReply', 'Awaiting reply')}
              </span>
            </span>
          </Button>
        )
      })}
    </section>
  )
}
