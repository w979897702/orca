import { useRef, useState, type FormEvent } from 'react'
import { Check, Inbox, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { Action, updateBoardItem } from './work-board-actions'
import { boardRpc, type Item } from './work-board-rpc'
import { localChatTarget, workSessionKey } from './work-board-session'
import { currentWorkStage, workStageLabels } from './work-stage-labels'
import {
  needsWorkDecision,
  workPriorityRank
} from '../../../../shared/work-items/work-board-decisions'
import type { WorkBoardSession } from '../../../../shared/work-items/work-board-session'

type InboxActions = { open: (id: string) => void; refresh: () => Promise<void> }

function QuickReply({
  item,
  session,
  refresh
}: {
  item: Item
  session: WorkBoardSession
  refresh: InboxActions['refresh']
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const label = t('workBoard.inbox.quickReply', 'Quick reply')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current || !draft.trim()) {
      return
    }
    sending.current = true
    setBusy(true)
    try {
      const { item: current } = await boardRpc('get', { id: item.id })
      if (current.orcaCoordinator !== workSessionKey(session) || !needsWorkDecision(current)) {
        throw new Error(
          t('workBoard.inbox.changed', 'This task changed. Check the workbench before replying.')
        )
      }
      const { sendStructuredAgentSessionMessage } =
        await import('@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender')
      const sent = sendStructuredAgentSessionMessage({
        sessionId: session.sessionId,
        target: localChatTarget,
        text: draft.trim(),
        delivery: 'queue-if-active',
        callerKeepsText: true
      })
      const outcome = await sent?.outcome
      if (outcome === 'recorded') {
        setDraft('')
        toast.success(t('workBoard.inbox.replySent', 'Reply sent to the coordinator.'))
      } else if (outcome === 'unconfirmed') {
        toast.warning(
          t(
            'workBoard.stages.unconfirmed',
            'Delivery is unconfirmed. Check the coordinator chat before retrying.'
          )
        )
      } else {
        toast.error(t('components.native-chat.messageNotSent', 'Message not sent'))
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      await refresh()
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <form className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-md" onSubmit={submit}>
      <Input
        density="compact"
        aria-label={label}
        placeholder={label}
        value={draft}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.nativeEvent.isComposing) {
            event.preventDefault()
          }
        }}
      />
      <Button type="submit" size="sm" disabled={busy || !draft.trim()}>
        <Send />
        {t('components.native-chat.composer.send', 'Send')}
      </Button>
    </form>
  )
}

function DecisionRow({ item, open, refresh }: { item: Item } & InboxActions) {
  const t = useTranslate()
  const session = item.orcaSessions?.find((s) => workSessionKey(s) === item.orcaCoordinator)
  const stage = currentWorkStage(item)
  const review = (item.display?.status ?? item.status) === 'in_review'
  return (
    <article className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={item.waiting ? 'warning' : 'secondary'}>
          {item.waiting ? (
            <>
              <span aria-hidden className="size-1.5 rounded-full bg-status-warning" />
              {t('workBoard.native.waitingReply', 'Awaiting reply')}
            </>
          ) : (
            t('workBoard.native.inReview', 'In review')
          )}
        </Badge>
        <span className="font-mono text-2xs text-muted-foreground">{item.identifier}</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {item.groupName ?? t('workBoard.native.ungrouped', 'Ungrouped')}
        </span>
        {stage && (
          <Badge variant="compactMuted">{workStageLabels(t, item.workflowPreset)[stage]}</Badge>
        )}
      </div>
      <div className="min-w-0 space-y-1">
        <h3 className="text-sm font-semibold break-words">{item.title}</h3>
        {item.liveSummary && (
          <p className="line-clamp-2 text-sm break-words text-muted-foreground">
            {item.liveSummary}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {session?.kind === 'chat' && (
          <QuickReply key={session.sessionId} item={item} session={session} refresh={refresh} />
        )}
        <div className="ml-auto flex items-center gap-2">
          {review && (
            <Action
              variant="ghost"
              run={async () => {
                await updateBoardItem(item, { status: 'done' }, t)
                await refresh()
              }}
            >
              <Check />
              {t('workBoard.stages.markDone', 'Mark as done')}
            </Action>
          )}
          <Button size="sm" variant="outline" onClick={() => open(item.id)}>
            {t('workBoard.inbox.openWorkbench', 'Open workbench')}
          </Button>
        </div>
      </div>
    </article>
  )
}

export function WorkBoardDecisionInbox({
  items,
  query,
  open,
  refresh,
  back
}: {
  items: Item[]
  query: string
  back: () => void
} & InboxActions) {
  const t = useTranslate()
  if (!items.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <Inbox aria-hidden className="size-7 text-muted-foreground" />
        <p className="text-sm">
          {t('workBoard.inbox.empty', 'All clear. No tasks are waiting for your decision.')}
        </p>
        <Button size="sm" variant="outline" onClick={back}>
          {t('workBoard.inbox.back', 'Back to board')}
        </Button>
      </div>
    )
  }
  const needle = query.trim().toLocaleLowerCase()
  const rows = items
    .filter((item) =>
      [item.identifier, item.title, item.groupName, item.liveSummary]
        .join(' ')
        .toLocaleLowerCase()
        .includes(needle)
    )
    .sort(
      (a, b) =>
        Number(!!b.waiting) - Number(!!a.waiting) ||
        workPriorityRank[a.priority] - workPriorityRank[b.priority]
    )
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-3">
      {rows.map((item) => (
        <DecisionRow key={item.id} item={item} open={open} refresh={refresh} />
      ))}
      {!rows.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {t('components.native-chat.find.noResults', 'No results')}
        </p>
      )}
    </div>
  )
}
