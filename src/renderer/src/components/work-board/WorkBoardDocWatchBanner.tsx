import { useState } from 'react'
import { ChevronDown, ChevronRight, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { trackBoardUsage, boardRpc, type Item, type Workspace } from './work-board-rpc'
import { useTranslate } from '@/i18n/use-translate'
import { Action } from './work-board-actions'
import { sendWorkCoordinatorInstruction } from './work-board-session'
import {
  buildDocWatchReviewInstruction,
  formatBeijingDateTime
} from '../../../../shared/work-items/doc-watch-instruction'
import { docWatchStatus, docReasons } from '../../../../shared/work-items/doc-watch-labels'
import {
  acknowledgeReviewedDocs,
  docWatchAckParams,
  docWatchControls,
  workDocUpdates
} from '../../../../shared/work-items/doc-watch'

const reviewing = new Set<string>()

export async function reviewDocumentUpdates(
  item: Item,
  refresh: () => Promise<void>,
  workspace?: Workspace
) {
  const updates = workDocUpdates(item, item.docWatch)
  if (!updates.length || reviewing.has(item.id)) {
    return
  }
  reviewing.add(item.id)
  try {
    const instruction = buildDocWatchReviewInstruction(
      item,
      workspace?.repositories.map((r) => r.name) ?? [],
      updates
    )
    await sendWorkCoordinatorInstruction(item.id, instruction)
    trackBoardUsage('impact')
    try {
      const { stale, ackFailed } = await acknowledgeReviewedDocs(updates, (params) =>
        boardRpc('docWatch.ack', { ...params, automatic: true })
      )
      if (ackFailed) {
        throw new Error(
          translate(
            'workFirst.docsSyncFailed',
            'Instruction sent. Some updates could not be marked as synced.'
          )
        )
      }
      if (stale) {
        throw docsChanged()
      }
    } finally {
      await refresh()
    }
  } finally {
    reviewing.delete(item.id)
  }
}

function docsChanged() {
  return new Error(
    translate(
      'workFirst.docsChanged',
      'Some documents changed again. Review the remaining updates.'
    )
  )
}

export async function acknowledgeUpdates(
  updates: ReturnType<typeof workDocUpdates>,
  refresh: () => Promise<void>
) {
  let stale = false
  try {
    for (const entry of updates) {
      const result = await boardRpc('docWatch.ack', docWatchAckParams(entry))
      stale ||= result.stale
    }
  } finally {
    await refresh()
  }
  if (stale) {
    throw docsChanged()
  }
}

export function CheckDocumentUpdates({
  workId,
  refresh,
  compact = false
}: {
  workId: string
  refresh: () => Promise<void>
  compact?: boolean
}) {
  const t = useTranslate()
  return (
    <Action
      size="xs"
      variant={compact ? 'ghost' : 'outline'}
      run={async () => {
        await boardRpc('docWatch.refresh', { targets: [workId], force: true })
        await refresh()
      }}
    >
      {compact
        ? t('workBoard.finish.docs', 'Check document updates')
        : t('workBoard.docWatch.check', 'Check for updates')}
    </Action>
  )
}

export function WorkBoardDocWatchBanner({
  item,
  workspace,
  refresh,
  controls = false
}: {
  item: Item
  workspace?: Workspace
  refresh: () => Promise<void>
  controls?: boolean
}) {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)
  const watch = item.docWatch

  const updates = workDocUpdates(item, watch)
  const workId = item.id
  if (item.status === 'done' || item.status === 'canceled') {
    return null
  }
  if (controls) {
    const entries = docWatchControls(item.id, watch, item.description, workspace?.resources)
    if (!entries.length) {
      return null
    }
    return (
      <section className="mb-3 grid gap-1 text-xs">
        <div className="flex items-center justify-between">
          <strong>{t('workBoard.sentinel.watch', 'Document watch')}</strong>
          <CheckDocumentUpdates workId={workId} refresh={refresh} />
        </div>
        {entries.map((e) => (
          <div key={e.url} className="flex items-center gap-2">
            <span title={e.url} className="min-w-0 flex-1 truncate">
              {entries.some((other) => other.name === e.name && other.url !== e.url)
                ? `${e.name} · ${new URL(e.url).pathname.split('/').pop()}`
                : e.name}
            </span>
            <span className="text-muted-foreground">{docWatchStatus(e, t)}</span>
            <Action
              size="xs"
              run={async () => {
                await boardRpc('docWatch.setMuted', { workId, url: e.url, muted: !e.muted })
                await refresh()
              }}
            >
              {e.muted
                ? t('workBoard.docWatch.unmute', 'Resume watching')
                : t('workBoard.docWatch.mute', 'Mute link')}
            </Action>
          </div>
        ))}
        {entries
          .filter((e) => e.error && !e.muted)
          .map((e) => (
            <span key={e.url} role="alert">
              {e.name} · {e.error}
            </span>
          ))}
      </section>
    )
  }
  if (!updates.length) {
    return null
  }
  const Chevron = expanded ? ChevronDown : ChevronRight
  const summary = t('workBoard.docWatch.summary', 'Updated documents: {{total}}', {
    total: updates.length
  })
  const reasons = docReasons(updates, t)
  const review = t('workBoard.docWatch.review', 'Ask coordinator to assess impact')
  return (
    <section
      data-work-notice=""
      className="max-h-44 shrink-0 overflow-auto scrollbar-sleek text-xs"
    >
      <div className="flex min-w-0 items-center gap-1">
        <CircleAlert aria-hidden size={15} />
        <span className="min-w-0 flex-1 basis-52 py-1.5 font-medium tabular-nums">
          {summary}
          <span className="font-normal">
            {' · '}
            {reasons.slice(0, 2).join(' · ')}
            {reasons.length > 2 &&
              ` · ${t('workBoard.docWatch.more', '{{total}} more', { total: reasons.length - 2 })}`}
          </span>
        </span>
        <Action
          size="xs"
          variant="ghost"
          title={review}
          className="min-w-0 shrink"
          run={() => reviewDocumentUpdates(item, refresh, workspace)}
        >
          <span className="truncate">{review}</span>
        </Action>
        <Button
          size="xs"
          variant="ghost-inset"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Chevron />
          {expanded
            ? t('components.native-chat.prompt.collapse', 'Collapse')
            : t('workBoard.stages.expand', 'Expand')}
        </Button>
      </div>
      <div data-work-disclosure="" hidden={!expanded} inert={!expanded}>
        {updates.map((e) => (
          <div key={e.url} className="mt-1 flex flex-wrap items-center gap-2">
            <span className="grid min-w-0 flex-1 basis-52 gap-0.5 break-words" title={e.url}>
              <span className="font-medium">{docReasons([e], t).join(' · ')}</span>
              <span className="text-muted-foreground">
                {e.name}
                {e.updatedAt && ` · ${formatBeijingDateTime(e.updatedAt, true)}`}
              </span>
            </span>
            <Action size="xs" variant="ghost" run={() => acknowledgeUpdates([e], refresh)}>
              {t('workBoard.docWatch.ack', 'Mark as synced')}
            </Action>
            <Action
              size="xs"
              variant="ghost-muted"
              run={async () => {
                await boardRpc('docWatch.setMuted', { workId, url: e.url, muted: true })
                await refresh()
              }}
            >
              {t('workBoard.docWatch.mute', 'Mute link')}
            </Action>
          </div>
        ))}
        <div className="mt-1 flex justify-end">
          <Action size="xs" variant="secondary" run={() => acknowledgeUpdates(updates, refresh)}>
            {t('workFirst.allSynced', 'All synced')}
          </Action>
        </div>
      </div>
    </section>
  )
}
