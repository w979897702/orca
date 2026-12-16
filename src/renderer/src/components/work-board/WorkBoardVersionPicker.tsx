import { ChevronDown } from 'lucide-react'
import { useState, useContext } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import {
  parseWorkVersionInput,
  workVersionLabel,
  releaseCalendarDay,
  releaseCountdown
} from '../../../../shared/work-items/release-calendar'
import { countdownLabel, WorkVersions } from './work-board-release-calendar'

export function WorkBoardVersionPicker({
  value,
  change,
  compact = false
}: {
  value: string | null
  change: (version: string | null) => void | Promise<void>
  compact?: boolean
}) {
  const t = useTranslate()
  const options = useContext(WorkVersions)
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = t('workBoard.calendar.version', 'Version')
  const empty = t('workBoard.versionPicker.none', 'No version')
  const selected = workVersionLabel(value, options)
  const today = releaseCalendarDay()
  async function choose(label: string | null | undefined) {
    if (label === undefined) {
      setError(t('workBoard.versionPicker.invalid', 'Enter a version such as 2.4.0 or 240.'))
      return
    }
    setBusy(true)
    try {
      if (label !== value) {
        await change(label)
      }
      setOpen(false)
    } catch (cause) {
      toast.error(String(cause))
    }
    setBusy(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setInput('')
          setError('')
        }
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={compact ? 'xs' : 'default'}
          className={compact ? 'w-full min-w-0 justify-between' : undefined}
          aria-label={compact ? title : undefined}
          variant="outline"
          disabled={busy}
        >
          <span className="truncate">
            {compact && !selected ? `＋ ${title}` : (selected ?? empty)}
          </span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-work-popup=""
        tone="menu"
        align={compact ? 'start' : 'end'}
        className="w-72"
      >
        <div className="grid gap-2 p-2">
          <div className="grid gap-1">
            <Button
              type="button"
              size="sm"
              variant={selected ? 'ghost' : 'secondary'}
              aria-pressed={!selected}
              disabled={busy}
              onClick={() => void choose(null)}
            >
              {empty}
            </Button>
            <div className="scrollbar-sleek grid max-h-48 gap-1 overflow-y-auto">
              {options.map((entry) => {
                const hint = countdownLabel(t, releaseCountdown(entry, today))
                return (
                  <Button
                    key={entry.version}
                    type="button"
                    size="sm"
                    variant={selected === entry.label ? 'secondary' : 'ghost'}
                    aria-pressed={selected === entry.label}
                    disabled={busy}
                    onClick={() => void choose(entry.label)}
                  >
                    <span className="flex-1 text-left">{entry.label}</span>
                    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
                  </Button>
                )
              })}
            </div>
          </div>
          <form
            className="flex gap-2 border-t pt-2"
            onSubmit={(e) => {
              e.stopPropagation()
              e.preventDefault()
              void choose(parseWorkVersionInput(input, options))
            }}
          >
            <Input
              aria-label={title}
              value={input}
              placeholder={t('workBoard.versionPicker.custom', 'New version')}
              onChange={(e) => {
                setInput(e.target.value)
                setError('')
              }}
              disabled={busy}
            />
            <Button type="submit" disabled={busy || !input.trim()}>
              {t('workBoard.native.save', 'Save')}
            </Button>
          </form>
          {error && (
            <span className="text-xs text-destructive" role="alert">
              {error}
            </span>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
