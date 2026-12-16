import { translate } from '@/i18n/i18n'
import { trackBoardUsage, boardRpc, type Item, type Workspace } from './work-board-rpc'
import { useTranslate } from '@/i18n/use-translate'
import { Action } from './work-board-actions'
import { sendWorkCoordinatorInstruction } from './work-board-session'
import {
  buildDocWatchReviewInstruction,
  formatBeijingDateTime
} from '../../../../shared/work-items/doc-watch-instruction'
import { docWatchStatus, docReasonLabel } from '../../../../shared/work-items/doc-watch-labels'
import { docWatchControls, workDocUpdates } from '../../../../shared/work-items/doc-watch'

export async function reviewDocumentUpdates(item: Item, workspace?: Workspace) {
  const instruction = buildDocWatchReviewInstruction(
    item,
    workspace?.repositories.map((r) => r.name) ?? [],
    workDocUpdates(item, item.docWatch)
  )
  await sendWorkCoordinatorInstruction(item.id, instruction)
  trackBoardUsage('impact')
}

export async function acknowledgeUpdates(
  updates: ReturnType<typeof workDocUpdates>,
  refresh: () => Promise<void>
) {
  let stale = false
  try {
    for (const entry of updates) {
      const result = await boardRpc('docWatch.ack', {
        workId: entry.workId,
        url: entry.url,
        expectedVersion: entry.latest?.version ?? null,
        expectedComments: entry.latest?.comments ?? null
      })
      stale ||= result.stale
    }
  } finally {
    await refresh()
  }
  if (stale) {
    throw new Error(
      translate(
        'workFirst.docsChanged',
        'Some documents changed again. Review the remaining updates.'
      )
    )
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
  return (
    <section className="max-h-44 shrink-0 overflow-auto scrollbar-sleek border-b bg-card px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{t('workBoard.docWatch.title', 'PRD / Figma updates')}</strong>
        <div className="flex flex-wrap gap-1">
          <Action size="xs" run={() => reviewDocumentUpdates(item, workspace)}>
            {t('workBoard.docWatch.review', 'Ask coordinator to assess impact')}
          </Action>
          <Action size="xs" run={() => acknowledgeUpdates(updates, refresh)}>
            {t('workFirst.allSynced', 'All synced')}
          </Action>
        </div>
      </div>
      {updates.map((e) => (
        <div key={e.url} className="mt-1 flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate" title={e.url}>
            {e.name} · {e.reasons.map((r) => docReasonLabel(r, t)).join(' · ')}
            {e.updatedAt && ` · ${formatBeijingDateTime(e.updatedAt, true)}`}
          </span>
          <Action size="xs" run={() => acknowledgeUpdates([e], refresh)}>
            {t('workBoard.docWatch.ack', 'Mark as synced')}
          </Action>
          <Action
            size="xs"
            run={async () => {
              await boardRpc('docWatch.setMuted', { workId, url: e.url, muted: true })
              await refresh()
            }}
          >
            {t('workBoard.docWatch.mute', 'Mute link')}
          </Action>
        </div>
      ))}
    </section>
  )
}
