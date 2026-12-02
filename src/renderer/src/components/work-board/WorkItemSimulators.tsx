import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { FieldSelect } from './work-board-actions'
import { boardRpc, type Workspace } from './work-board-rpc'

export function WorkItemSimulators({
  space,
  choices,
  shared,
  openSettings,
  refresh
}: {
  space: Workspace
  choices: Record<'android' | 'ios', string[]>
  shared: boolean
  openSettings: () => void
  refresh: () => Promise<void>
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState<{ android: string; ios: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const summary =
    [
      space.androidSimulator && `Android · ${space.androidSimulator}`,
      space.iosSimulator && `iOS · ${space.iosSimulator}`
    ]
      .filter(Boolean)
      .join(' / ') || t('workBoard.native.unbound', 'Unbound')
  const settingsLabel = t('workBoard.native.simulatorSettings', 'Simulator settings')
  async function save() {
    if (!draft || saving) {
      return
    }
    setSaving(true)
    setError('')
    try {
      await boardRpc('workspace.update', {
        id: space.id,
        androidSimulator: draft.android || null,
        iosSimulator: draft.ios || null
      })
      await refresh()
      setDraft(null)
    } catch (err) {
      setError(String(err))
    } finally {
      setSaving(false)
    }
  }
  const empty = !choices.android.length && !choices.ios.length
  return (
    <section className="grid gap-3 border-t pt-3 text-xs">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-muted-foreground">
          {t('workBoard.native.simulators', 'Simulators')}
        </span>
        {draft || space.archivedAt ? (
          <span className="min-w-0 flex-1 break-words">{summary}</span>
        ) : (
          <Button
            size="inlineText"
            title={summary}
            variant="ghost"
            className="min-h-8 min-w-0 flex-1 justify-start text-left"
            onClick={() => {
              setError('')
              setDraft({ android: space.androidSimulator ?? '', ios: space.iosSimulator ?? '' })
            }}
          >
            <span className="truncate">{summary}</span>
          </Button>
        )}
        {!empty && (
          <Button
            size="icon-xs"
            variant="ghost-muted"
            disabled={saving}
            aria-label={settingsLabel}
            title={settingsLabel}
            onClick={openSettings}
          >
            <Settings2 />
          </Button>
        )}
      </div>
      {empty && (
        <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
          {t('workBoard.native.noSimulators', 'No simulators configured.')}
          <Button size="sm" variant="link" onClick={openSettings}>
            {settingsLabel}
          </Button>
        </div>
      )}
      {space.archivedAt && (
        <p className="text-muted-foreground">
          {t(
            'workBoard.native.archivedSimulators',
            'Restore the archived workspace to change its bindings.'
          )}
        </p>
      )}
      {draft && !space.archivedAt && (
        <fieldset disabled={saving} className="grid min-w-0 gap-3">
          {(['android', 'ios'] as const).map((platform) => {
            const current = space[`${platform}Simulator`]
            const names = new Set([...choices[platform], ...(current ? [current] : [])])
            return (
              <FieldSelect
                key={platform}
                value={draft[platform]}
                change={(value) => setDraft({ ...draft, [platform]: value })}
                label={
                  platform === 'android'
                    ? t('workBoard.native.androidEmulator', 'Android emulator')
                    : t('workBoard.native.iOSSimulator', 'iOS simulator')
                }
                options={Object.fromEntries([
                  ['', t('workBoard.native.noBinding', 'No binding')],
                  ...Array.from(names, (name) => [name, name])
                ])}
              />
            )
          })}
          <p className="text-muted-foreground">
            {shared
              ? t(
                  'workBoard.native.sharedBindings',
                  'Changes apply to all work items linked to this workspace.'
                )
              : t(
                  'workBoard.native.sessionBindings',
                  'All execution sessions share these bindings.'
                )}
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void save()}>
              {t('workBoard.native.save', 'Save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t('workBoard.native.cancelDialog', 'Cancel')}
            </Button>
          </div>
        </fieldset>
      )}
      {space.agentsError && (
        <p role="alert" className="text-destructive">
          {space.agentsError}
        </p>
      )}
    </section>
  )
}
