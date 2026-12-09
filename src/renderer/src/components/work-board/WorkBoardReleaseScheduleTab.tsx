import { ArrowUpRight, Link2, Loader2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { compareReleaseVersions } from '../../../../shared/work-items/release-calendar'
import { scheduleIncludesUser } from '../../../../shared/work-items/release-schedule'
import type { useScheduleSentinel } from './work-board-sentinels'
import { WorkBoardScheduleDiff } from './WorkBoardScheduleDiff'
import { withBoardActionCleanup } from './work-board-actions'
import { boardRpc } from './work-board-rpc'
import { useBoardLabels } from './work-board-labels'

export function WorkBoardReleaseScheduleTab({
  refresh,
  schedule,
  openWork
}: {
  schedule: ReturnType<typeof useScheduleSentinel>
  refresh: () => Promise<void>
  openWork: (workId: string) => void
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { priorities } = useBoardLabels()
  const { state, updated: setState } = schedule
  const [url, setUrl] = useState<string>()
  const [version, setVersion] = useState('')
  const [mine, setMine] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(new Set<string>())
  const [busy, setBusy] = useState<'sync' | 'import'>()
  const [error, setError] = useState('')
  const source = url ?? state?.sourceUrl ?? ''
  const records = state?.records ?? []
  const versions = [...new Set(records.map((r) => r.version).filter(Boolean))].sort((a, b) =>
    compareReleaseVersions({ version: b }, { version: a })
  )
  const needle = query.trim().toLowerCase()
  const user = state?.currentUser
  const visible = records.filter(
    (r) =>
      (!version || r.version === version) &&
      (!mine || scheduleIncludesUser(r, user)) &&
      (!needle || [r.title, r.status].some((v) => v.toLowerCase().includes(needle)))
  )
  const available = visible
    .filter((r) => !state?.importedByRecordId[r.recordId])
    .map((r) => r.recordId)
  const picked = available.filter((id) => selected.has(id))
  const all = available.length > 0 && picked.length === available.length
  function toggle(ids: string[], value: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (value) {
          next.add(id)
        } else {
          next.delete(id)
        }
      }
      return next
    })
  }
  function perform(kind: 'sync' | 'import', request: () => Promise<void>) {
    setBusy(kind)
    setError('')
    return withBoardActionCleanup(request, () => setBusy(undefined)).catch((cause) =>
      setError(String(cause))
    )
  }
  function sync() {
    return perform('sync', async () => {
      const next = await boardRpc('schedule.sync', { url: source.trim() })
      setState(next)
      setUrl(next.sourceUrl)
      setSelected(new Set())
      if (!next.records.some((r) => r.version === version)) {
        setVersion('')
      }
      if (!next.currentUser) {
        setMine(false)
      }
    })
  }
  function importRecords(ids = picked) {
    return perform('import', async () => {
      const result = await boardRpc('schedule.import', {
        recordIds: ids,
        sourceUrl: state?.sourceUrl
      })
      setState(result.state)
      setSelected(
        (current) =>
          new Set(
            [...current].filter(
              (id) => !ids.includes(id) || result.failures.some((f) => f.recordId === id)
            )
          )
      )
      if (result.failures.length) {
        setError(
          result.failures
            .map(
              (f) =>
                `${records.find((r) => r.recordId === f.recordId)?.title || f.recordId} · ${f.message}`
            )
            .join('\n')
        )
      }
      await refresh()
      const id = result.created[0] ?? result.linked[0]
      if (id) {
        toast.success(
          t('workBoard.schedule.result', 'Imported {{count}}', { count: result.created.length }),
          {
            action: {
              label: t('workBoard.calendar.view', 'View in cockpit'),
              onClick: () => openWork(id)
            }
          }
        )
      }
    })
  }
  const health = state?.health
  const hint =
    health?.status === 'missing_scope'
      ? t(
          'workBoard.schedule.missingScope',
          'Grant Feishu Base read access in a terminal, then sync again.'
        )
      : health?.status === 'needs_auth'
        ? t('workBoard.calendar.needsAuth', 'Sign in to Feishu in a terminal, then sync again.')
        : health?.status === 'unavailable'
          ? t(
              'workBoard.schedule.unavailable',
              'Install and configure lark-cli to sync this table.'
            )
          : health?.status === 'forbidden'
            ? t(
                'workBoard.schedule.forbidden',
                'Check the signed-in account and ask the table owner for read access.'
              )
            : health?.status === 'error'
              ? health.message
              : ''
  return (
    <div className="grid gap-3 pt-1">
      {state?.unreadDiff && (
        <WorkBoardScheduleDiff
          state={state}
          busy={!!busy}
          importRecord={(id) => importRecords([id])}
          ack={async () => setState(await boardRpc('schedule.ackDiff'))}
        />
      )}
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (source.trim() && !busy) {
            void sync()
          }
        }}
      >
        <label htmlFor="release-schedule-url" className="text-sm font-medium">
          {t('workBoard.schedule.source', 'Feishu Base URL')}
        </label>
        <div className="flex gap-2">
          <Input
            id="release-schedule-url"
            type="url"
            density="compact"
            className="min-w-0 flex-1"
            value={source}
            disabled={!!busy}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button size="sm" variant="outline" disabled={!!busy || !source.trim()} type="submit">
            {busy === 'sync' ? (
              <Loader2 className="animate-spin motion-reduce:animate-none" />
            ) : (
              <RefreshCw />
            )}
            {t('workBoard.schedule.sync', 'Sync schedule')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {state?.lastSyncedAt
            ? t('workBoard.schedule.synced', 'Last synced {{time}} · {{count}} records', {
                time: new Date(state.lastSyncedAt).toLocaleString(locale, {
                  dateStyle: 'short',
                  timeStyle: 'short'
                }),
                count: records.length
              })
            : t('workBoard.schedule.setup', 'Paste the table or view URL, then sync the schedule.')}
        </p>
        {state?.truncated && (
          <p className="text-xs text-status-warning-text">
            {t(
              'workBoard.schedule.truncated',
              'Showing the first three pages. Select a narrower Feishu view to see other records.'
            )}
          </p>
        )}
      </form>
      {hint && (
        <div
          role="status"
          className="grid gap-1 rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-text"
        >
          <p>{hint}</p>
          {health?.fixCommand && <code className="select-text break-all">{health.fixCommand}</code>}
        </div>
      )}
      {(error || schedule.error) && (
        <p
          role="alert"
          className="max-h-24 scrollbar-sleek overflow-auto whitespace-pre-line text-xs text-destructive"
        >
          {error || schedule.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
        <Select
          value={JSON.stringify(version)}
          onValueChange={(v) => {
            setVersion(JSON.parse(v))
            setSelected(new Set())
          }}
        >
          <SelectTrigger aria-label={t('workBoard.calendar.version', 'Version')} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='""'>
              {t('workBoard.schedule.allVersions', 'All versions')}
            </SelectItem>
            {versions.map((v) => (
              <SelectItem key={v} value={JSON.stringify(v)}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-xs">
          <Switch
            size="compact"
            checked={mine}
            disabled={!user}
            onCheckedChange={(v) => {
              setMine(v)
              setSelected(new Set())
            }}
          />
          {t('workBoard.schedule.mine', 'Assigned to me')}
        </label>
        <Input
          className="min-w-36 flex-1"
          density="compact"
          type="search"
          aria-label={t('workBoard.schedule.search', 'Search title or status')}
          placeholder={t('workBoard.schedule.search', 'Search title or status')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelected(new Set())
          }}
        />
      </div>
      <ul className="scrollbar-sleek max-h-[42dvh] divide-y overflow-auto rounded-md border">
        {visible.map((r) => {
          const workId = state?.importedByRecordId[r.recordId]
          return (
            <li key={r.recordId} className="flex items-center gap-3 px-3 py-2.5">
              <Checkbox
                aria-label={r.title}
                checked={!!workId || selected.has(r.recordId)}
                disabled={!!workId || !!busy}
                onCheckedChange={(v) => toggle([r.recordId], v === true)}
              />
              <div className="grid min-w-0 flex-1 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-words text-sm font-medium">{r.title}</span>
                  <Badge variant={r.priority === 'none' ? 'compactMuted' : r.priority}>
                    {priorities[r.priority]}
                  </Badge>
                  {r.isMinimal && (
                    <Badge variant="compactMuted">
                      {t('workBoard.schedule.minimal', 'Minimal request')}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {r.version && <span className="font-mono">{r.version}</span>}
                  <span>{r.status}</span>
                  {r.developers.length > 0 && (
                    <span>{r.developers.map((p) => p.name || p.id).join(' · ')}</span>
                  )}
                  <span
                    className="inline-flex items-center gap-1"
                    aria-label={t('workBoard.schedule.links', '{{count}} resource links', {
                      count: r.resources.length
                    })}
                  >
                    <Link2 className="size-3" />
                    {r.resources.length}
                  </span>
                </div>
              </div>
              {workId && (
                <Button size="xs" variant="ghost" onClick={() => openWork(workId)}>
                  {t('workBoard.schedule.imported', 'Imported · {{id}}', {
                    id: state!.identifiersByWorkId[workId]
                  })}
                  <ArrowUpRight />
                </Button>
              )}
            </li>
          )
        })}
        {!visible.length && (
          <li className="px-3 py-5 text-center text-xs text-muted-foreground">
            {!state
              ? t('workBoard.native.loadingTaskCenter', 'Loading Task Center…')
              : t('workBoard.schedule.empty', 'No matching requests')}
          </li>
        )}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <label className="flex items-center gap-2 text-xs">
          <Checkbox
            checked={all || (picked.length > 0 ? 'indeterminate' : false)}
            disabled={!available.length || !!busy}
            onCheckedChange={() => toggle(available, !all)}
          />
          {t('workBoard.schedule.selectAll', 'Select all unimported results')}
        </label>
        <Button size="sm" disabled={!picked.length || !!busy} onClick={() => void importRecords()}>
          {busy === 'import' && <Loader2 className="animate-spin motion-reduce:animate-none" />}
          {t('workBoard.schedule.import', 'Import selected to cockpit ({{count}})', {
            count: picked.length
          })}
        </Button>
      </div>
    </div>
  )
}
