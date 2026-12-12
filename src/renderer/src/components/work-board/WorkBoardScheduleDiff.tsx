import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import { Action } from './work-board-actions'
import { sendWorkCoordinatorInstruction } from './work-board-session'
import type {
  ReleaseScheduleState,
  ScheduleUpdate
} from '../../../../shared/work-items/release-schedule'

function linkChanges(change: ScheduleUpdate) {
  if (!change.resources) {
    return []
  }
  const { from, to } = change.resources
  return [
    ...from.filter((r) => !to.some((next) => next.url === r.url)).map((r) => ({ ...r, sign: '−' })),
    ...to.filter((r) => !from.some((old) => old.url === r.url)).map((r) => ({ ...r, sign: '+' }))
  ]
}

export function WorkBoardScheduleDiff({
  state,
  busy,
  importRecord,
  ack
}: {
  state: ReleaseScheduleState
  busy: boolean
  importRecord: (id: string) => Promise<void>
  ack: () => Promise<void>
}) {
  const t = useTranslate()
  const diff = state.unreadDiff
  if (!diff) {
    return null
  }
  const records = new Map(state.records.map((r) => [r.recordId, r]))
  return (
    <section className="grid gap-2 rounded-md border border-status-warning-border bg-status-warning-background p-3 text-xs">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          {t('workBoard.sentinel.scheduleTitle', 'Schedule changes')}
        </h3>
        <Action size="xs" variant="ghost" disabled={busy} run={ack}>
          {t('workBoard.sentinel.ack', 'Mark as read')}
        </Action>
      </header>
      <ul className="scrollbar-sleek grid max-h-48 gap-2 overflow-y-auto">
        {diff.added.map((r) => (
          <li key={`new${r.recordId}`} className="flex flex-wrap items-center gap-2">
            <Badge variant="compactOutline">{t('workBoard.sentinel.added', 'New request')}</Badge>
            <span className="font-medium">{r.title}</span>
            <span>{r.version}</span>
            {r.includesCurrentUser && (
              <Badge variant="compactMuted">
                {t('workBoard.sentinel.assigned', 'Assigned to me')}
              </Badge>
            )}
            {records.has(r.recordId) && !state.importedByRecordId[r.recordId] && (
              <Action size="xs" disabled={busy} run={() => importRecord(r.recordId)}>
                {t('workBoard.sentinel.importOne', 'Import')}
              </Action>
            )}
          </li>
        ))}
        {diff.versionChanged.map((r) => (
          <li key={`move${r.recordId}`} className="flex flex-wrap items-center gap-2">
            <Badge variant="warning">{t('workBoard.sentinel.rescheduled', 'Rescheduled')}</Badge>
            <span className="font-medium">{r.title}</span>
            <span>
              {r.fromVersion || '—'} → {r.toVersion || '—'}
            </span>
            {r.workItemId && <span>{state.identifiersByWorkId[r.workItemId]}</span>}
          </li>
        ))}
        {diff.deleted?.map((r) => (
          <li key={`deleted${r.recordId}`}>
            <Badge variant="warning">
              {t('workBoard.sentinel.removed', 'Removed from schedule')}
            </Badge>{' '}
            {r.title}
          </li>
        ))}
        {diff.updated.map((change) => {
          const record = records.get(change.recordId)
          const links = linkChanges(change)
          const { workItemId } = change
          return (
            <li key={change.recordId} className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="medium">{t('workBoard.sentinel.updated', 'Work updated')}</Badge>
                <span className="font-medium">{change.title}</span>
                {workItemId && <span>{state.identifiersByWorkId[workItemId]}</span>}
                {record &&
                  workItemId &&
                  state.importedByRecordId[record.recordId] === workItemId && (
                    <Action
                      size="xs"
                      disabled={busy}
                      run={() =>
                        sendWorkCoordinatorInstruction(
                          workItemId,
                          [
                            `${state.identifiersByWorkId[workItemId]} · 同步最新 PRD`,
                            `飞书排期需求：${record.title}`,
                            change.status &&
                              `状态：${change.status.from || '—'} → ${change.status.to || '—'}`,
                            ...(['qaDate', 'releaseDate'] as const).map(
                              (field) =>
                                change[field] &&
                                [
                                  field === 'qaDate' ? '提测' : '发版',
                                  change[field].from ?? '—',
                                  '→',
                                  change[field].to ?? '—'
                                ].join(' ')
                            ),
                            ...links.map((r) => `资料变动：${r.sign} ${r.name} ${r.url}`),
                            `最新资料：${JSON.stringify(record.resources)}`,
                            '请读取当前 PRD 与设计资料，核对本 Work 的需求和进度，向用户说明需要同步的变化。'
                          ]
                            .filter(Boolean)
                            .join('\n')
                        )
                      }
                    >
                      {t('workBoard.sentinel.notify', 'Notify coordinator to sync latest PRD')}
                    </Action>
                  )}
              </div>
              {(['qaDate', 'releaseDate'] as const).map(
                (field) =>
                  change[field] && (
                    <span key={field}>
                      {field === 'qaDate'
                        ? t('workBoard.calendar.qa', 'QA')
                        : t('workBoard.calendar.release', 'Release')}{' '}
                      {change[field].from || '—'} → {change[field].to || '—'}
                    </span>
                  )
              )}
              {change.status && (
                <span>
                  {change.status.from || '—'} → {change.status.to || '—'}
                </span>
              )}
              {links.map((r) => (
                <span key={r.url} className="truncate text-muted-foreground" title={r.url}>
                  {r.sign} {r.name} · {r.url}
                </span>
              ))}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
