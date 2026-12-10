import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import {
  normalizeVersionKey,
  releaseMilestones,
  type ReleaseCalendarState,
  type ReleaseDates
} from '../../../../shared/work-items/release-calendar'
import { boardRpc } from './work-board-rpc'
import { milestoneLabels } from './work-board-release-calendar'
export function WorkBoardReleaseDates({
  state,
  updated,
  label: initialLabel,
  close
}: {
  state?: ReleaseCalendarState
  updated: (next: ReleaseCalendarState) => void
  label: string
  close: () => void
}) {
  const t = useTranslate()
  const labels = milestoneLabels(t)
  const [label, setLabel] = useState(initialLabel)
  const version = normalizeVersionKey(label)
  const manual = state?.manualVersions.find((v) => v.version === version)
  const [dates, setDates] = useState<ReleaseDates>(manual ?? {})
  const inheritedDates = state?.versions.find((v) => v.version === version)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function edit(next: string) {
    setLabel(next)
    setDates(state?.manualVersions.find((v) => v.version === normalizeVersionKey(next)) ?? {})
  }
  async function change(run: () => Promise<ReleaseCalendarState>) {
    setBusy(true)
    setError('')
    try {
      updated(await run())
      close()
      setBusy(false)
    } catch (cause) {
      setError(String(cause))
      setBusy(false)
    }
  }
  return (
    <form
      className="grid gap-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (version && !busy) {
          const overrides = Object.fromEntries(
            releaseMilestones
              .map((key) => [`${key}Date`, dates[`${key}Date`]])
              .filter(([, value]) => value)
          )
          void change(() => boardRpc('calendar.saveVersion', { version: label, ...overrides }))
        }
      }}
    >
      <h3 className="text-sm font-semibold">{t('workBoard.calendar.manual', 'Manual dates')}</h3>
      <p className="text-xs text-muted-foreground">
        {t('workBoard.calendar.inherit', 'Leave a date blank to use the Feishu date.')}
      </p>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">
          {t('workBoard.calendar.version', 'Version')}
          <Input
            required
            maxLength={64}
            density="compact"
            placeholder="2.1.5"
            value={label}
            onChange={(e) => {
              const next = e.target.value
              const key = normalizeVersionKey(next)
              if (
                key !== version &&
                (manual || inheritedDates || state?.manualVersions.some((v) => v.version === key))
              ) {
                edit(next)
              } else {
                setLabel(next)
              }
            }}
          />
        </label>
        {releaseMilestones.map((key) => (
          <label key={key} className="grid min-w-0 gap-1 text-xs">
            {labels[key]}
            <Input
              type="date"
              density="compact"
              value={dates[`${key}Date`] ?? inheritedDates?.[`${key}Date`] ?? ''}
              onChange={(e) => setDates({ ...dates, [`${key}Date`]: e.target.value })}
            />
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {manual && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void change(() => boardRpc('calendar.deleteVersion', { version: manual.version }))
            }
          >
            <Trash2 />
            {t('workBoard.calendar.remove', 'Remove override')}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!version || busy || !state}>
          {t('workBoard.native.save', 'Save')}
        </Button>
      </div>
    </form>
  )
}
