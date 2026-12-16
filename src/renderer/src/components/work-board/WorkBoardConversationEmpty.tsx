import { trackBoardUsage, boardRpc, type Item, type Choice } from './work-board-rpc'
import { useState } from 'react'
import { ArrowUpRight, Loader2, MessageSquare, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'
import { Action } from './work-board-actions'
import { workAgentName } from './WorkBoardCoordinator'

export function WorkBoardConversationEmpty({
  item,
  session,
  choices,
  readOnly,
  readError,
  onStarted,
  openWorkspace
}: {
  item: Item
  session?: WorkBoardSession
  readOnly: boolean
  choices: Choice[]
  readError: string
  onStarted: (key: string) => Promise<void>
  openWorkspace: () => Promise<void>
}) {
  const t = useTranslate()
  const [starting, setStarting] = useState(false)
  const finished = readOnly
  async function start(selected?: string) {
    setStarting(true)
    await boardRpc('openCoordinator', {
      id: item.id,
      selected,
      presentation: 'background'
    })
      .then(async (result) => {
        if (!result.session) {
          throw new Error(
            t(
              'workBoard.native.coordinatorSessionIsUnavailable',
              'Coordinator session is unavailable'
            )
          )
        }
        trackBoardUsage('coordinator')
        await onStarted(result.key)
      })
      .catch((error) => toast.error(String(error)))
      .finally(() => setStarting(false))
  }
  const terminal = session?.kind === 'terminal'
  const Icon = terminal ? Terminal : MessageSquare
  return (
    <div className="scrollbar-sleek flex h-full min-h-0 overflow-auto px-6 py-8">
      <div
        data-work-empty=""
        className="m-auto flex w-full max-w-sm flex-col items-center text-center"
      >
        <span className="grid size-12 place-items-center rounded-xl border bg-muted text-muted-foreground">
          <Icon className="size-5" />
        </span>
        <h2 className="text-lg font-semibold">
          {finished && session
            ? session.title
            : terminal
              ? t('workBoard.native.terminal', 'Terminal')
              : finished || item.orcaCoordinator
                ? t('workBoard.native.noCoordinator', 'No linked coordinator')
                : t('workBoard.native.coordinator', 'Coordinator')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {terminal
            ? t('workBoard.native.terminalHint', 'Open the workspace to use this terminal session.')
            : finished || item.orcaCoordinator
              ? t(
                  'workBoard.native.historyHintDetails',
                  'View requirements and linked sessions in Details.'
                )
              : t(
                  'workBoard.native.startChatHint',
                  'Start a coordinator to chat here about this work.'
                )}
        </p>
        {terminal || (finished && session) ? (
          <Action variant="default" run={openWorkspace}>
            {t('workBoard.native.openInWorkspace', 'Open in workspace')} <ArrowUpRight />
          </Action>
        ) : (
          !finished &&
          !item.orcaCoordinator && (
            <>
              <Button size="sm" disabled={starting} onClick={() => void start()}>
                {starting && <Loader2 className="size-4 animate-spin" />}
                {t('workBoard.native.startCoordinator', 'Start coordinator')}
              </Button>
              {!!choices.length && (
                <div className="mt-3 grid w-full min-w-0 gap-1 border-t pt-4 text-left">
                  <h3 className="mb-1 text-xs font-medium text-muted-foreground">
                    {t(
                      'workBoard.native.chooseACoordinatorSession',
                      'Choose a coordinator session'
                    )}
                  </h3>
                  {choices.map((c) => (
                    <Button
                      key={c.key}
                      variant="outline"
                      size="sm"
                      className="w-full justify-start"
                      disabled={starting}
                      onClick={() => void start(c.key)}
                    >
                      <span className="shrink-0">{workAgentName(c.agent)}</span>
                      <span className="truncate">{c.title}</span>
                    </Button>
                  ))}
                </div>
              )}
              {readError && (
                <p role="alert" className="text-xs text-destructive">
                  {readError}
                </p>
              )}
            </>
          )
        )}
      </div>
    </div>
  )
}
